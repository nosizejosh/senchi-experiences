import { createHash } from 'node:crypto'
import { and, inArray, isNull } from 'drizzle-orm'
import { theme, themeBundleAlert } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { resendInstance } from '~~/server/utils/drivers'
import { alertTeam } from '~~/server/utils/teamAlert'
import { bookableThemesMissingProducts } from '../../../themes/server/utils/themeAdmin'
import { bundleAlertMessage, dueGaps, planGaps, type OpenGap } from '../../../themes/shared/utils/themeBundleAlerts'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { REMINDER_RULES } from '../../shared/utils/reminderRules'
import { attentionRecipients } from './attention'
import { brandSubject, siteBrand } from '../../../themes/shared/utils/siteBrand'

export const THEME_BUNDLE_QUEUE = 'themes.bundle-alerts'

/** An email that was refused waits this long before the next try (kept in memory: a restart tries again) */
const RETRY_MS = 15 * 60_000
let retryAfter = 0

/**
 * Every minute (#485, D265): store each bookable theme's bundle product
 * that is not on sale, close the ones that are back, and email the attention
 * addresses (D83) in one message what is new and what is still missing three
 * days after the first email, through the outbox (D88). Theme and product
 * addresses only. Without an address or email set up the rows are marked
 * `none` and not retried; a refused send waits 15 minutes.
 */
export async function runThemeBundleAlerts(now = new Date()): Promise<{ raised: number, cleared: number, told: number, notSent: number }> {
  const db = getAdminDB()
  const missing = Object.entries(await bookableThemesMissingProducts()).flatMap(([theme, list]) => list.map(b => ({ theme, product: b.product, label: b.label, reason: b.reason })))
  const rows = await db.select().from(themeBundleAlert).where(isNull(themeBundleAlert.clearedAt))
  const open: OpenGap[] = rows.map(r => ({ id: r.id, themeSlug: r.themeSlug, productSlug: r.productSlug, label: r.label, reason: r.reason, notifiedAt: r.notifiedAt, notifiedVia: r.notifiedVia, remindedAt: r.remindedAt }))
  const plan = planGaps(missing, open)
  if (plan.raise.length) {
    await db.insert(themeBundleAlert).values(plan.raise.map(g => ({ themeSlug: g.theme, productSlug: g.product, label: g.label.slice(0, 200), reason: g.reason.slice(0, 200) }))).onConflictDoNothing()
  }
  if (plan.clear.length) await db.update(themeBundleAlert).set({ clearedAt: now }).where(and(inArray(themeBundleAlert.id, plan.clear), isNull(themeBundleAlert.clearedAt)))
  const stillOpen = (await db.select().from(themeBundleAlert).where(isNull(themeBundleAlert.clearedAt)).orderBy(themeBundleAlert.firstSeenAt)).map(r => ({ id: r.id, themeSlug: r.themeSlug, productSlug: r.productSlug, label: r.label, reason: r.reason, notifiedAt: r.notifiedAt, notifiedVia: r.notifiedVia, remindedAt: r.remindedAt }))
  const { themeBundleAgainDays } = await rulesNow(REMINDER_RULES)
  const { first, again } = dueGaps(stillOpen, now, themeBundleAgainDays)
  if (!first.length && !again.length) return { raised: plan.raise.length, cleared: plan.clear.length, told: 0, notSent: 0 }
  if (retryAfter > now.getTime()) return { raised: plan.raise.length, cleared: plan.clear.length, told: 0, notSent: 0 }
  const mark = async (gaps: OpenGap[], isFirst: boolean, via: 'email' | 'none' | null, error: string | null) => {
    if (!gaps.length) return
    const set = isFirst
      ? (via ? { notifiedVia: via, notifiedAt: now, notifyError: error } : { notifyError: error })
      : (via ? { remindedAt: now, notifyError: error } : { notifyError: error })
    await db.update(themeBundleAlert).set(set).where(and(inArray(themeBundleAlert.id, gaps.map(g => g.id)), isNull(themeBundleAlert.clearedAt)))
  }
  const to = attentionRecipients()
  const config = useRuntimeConfig()
  const base = String(config.public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/$/, '')
  const from = String(config.public.appNotifyEmail || process.env.NUXT_APP_NOTIFY_EMAIL || '')
  // The occasions by their names, as staff know them (D265)
  const slugs = [...new Set([...first, ...again].map(g => g.themeSlug))]
  const names = Object.fromEntries((await db.select({ slug: theme.slug, name: theme.name }).from(theme).where(inArray(theme.slug, slugs))).map(t => [t.slug, t.name]))
  const msg = bundleAlertMessage(first, again, base, undefined, names, themeBundleAgainDays)
  const idem = createHash('sha256').update([...first, ...again].map(g => g.id).sort().join(',') + (again.length ? 'again' : '')).digest('hex').slice(0, 32)
  await alertTeam({ key: `bundle:${idem}`, title: msg.subject, what: '', path: '82brands/system/themes', base })
  if (!to.length || !from) {
    await mark(first, true, 'none', 'No address to send from or to')
    await mark(again, false, 'none', 'No address to send from or to')
    return { raised: plan.raise.length, cleared: plan.clear.length, told: 0, notSent: first.length + again.length }
  }
  const res = await resendInstance.emails.send(
    { from: `${siteBrand().name} <${from}>`, to, subject: brandSubject(msg.subject), text: msg.text },
    { idempotencyKey: `bundle-${idem}` }
  )
  if (res.error) {
    if ((res.error as { name?: string }).name === 'missing_api_key') {
      await mark(first, true, 'none', String(res.error.message).slice(0, 300))
      await mark(again, false, 'none', String(res.error.message).slice(0, 300))
      return { raised: plan.raise.length, cleared: plan.clear.length, told: 0, notSent: first.length + again.length }
    }
    // Left untold: tried again in 15 minutes
    retryAfter = now.getTime() + RETRY_MS
    await mark(first, true, null, String(res.error.message).slice(0, 300))
    await mark(again, false, null, String(res.error.message).slice(0, 300))
    console.error(`[themes] bundle alert email refused, trying again in 15 minutes: ${String(res.error.message).slice(0, 120)}`)
    return { raised: plan.raise.length, cleared: plan.clear.length, told: 0, notSent: 0 }
  }
  retryAfter = 0
  await mark(first, true, 'email', null)
  await mark(again, false, 'email', null)
  return { raised: plan.raise.length, cleared: plan.clear.length, told: first.length + again.length, notSent: 0 }
}
