import { createHash } from 'node:crypto'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { lateAlert, organization } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { resendInstance } from '~~/server/utils/drivers'
import { alertTeam } from '~~/server/utils/teamAlert'
import { lateAlertMessage, lateAlerts, sortUntold, type LateAlert } from '../../shared/utils/lateAlerts'
import { attentionRecipients } from './attention'
import { todayForHost } from './staffBookings'
import { brandSubject, siteBrand } from '../../../themes/shared/utils/siteBrand'

export const LATE_ALERT_QUEUE = 'today.late'

/** A host whose email was refused waits this long before the next try (kept in memory: a restart tries again) */
const RETRY_MS = 15 * 60_000
const retryAfter = new Map<string, number>()

/**
 * Each minute, for every host: the Today items that are red now are stored
 * once each (#397, D129), and whatever hasn't been told yet goes out in one
 * email to the attention addresses (D83: NUXT_ATTENTION_EMAILS, else the
 * super admins), through the outbox (D88). Booking codes and what is late
 * only. Without an address or email set up, the items are marked `none` and
 * not retried; a refused send waits 15 minutes; an item that stopped being
 * red before it was told is marked `none` too. One host's failure never
 * stops the others.
 */
export async function runLateAlerts(now = new Date()): Promise<{ hosts: number, raised: number, told: number, notSent: number }> {
  const db = getAdminDB()
  const hosts = await db.select({ id: organization.id, name: organization.name, slug: organization.slug }).from(organization).where(eq(organization.isHost, true))
  let raised = 0
  let told = 0
  let notSent = 0
  for (const h of hosts) {
    try {
      const items = lateAlerts(await todayForHost(h.id, now))
      if (items.length) {
        const rows = await db.insert(lateAlert).values(items.map(i => ({ organizationId: h.id, itemKey: i.key, kind: i.kind, bookingCode: i.code, what: i.what.slice(0, 200), due: i.due })))
          .onConflictDoNothing({ target: [lateAlert.organizationId, lateAlert.itemKey] }).returning({ id: lateAlert.id })
        raised += rows.length
      }
      const r = await tellHost(h, new Set(items.map(i => i.key)), now)
      told += r.told
      notSent += r.notSent
    }
    catch (err) {
      console.error(`[late] ${h.slug} skipped this run: ${String((err as Error)?.message ?? err).slice(0, 120)}`)
    }
  }
  if (notSent) console.warn(`[late] ${notSent} red item(s) marked not sent (no address, email not set up, or no longer late)`)
  return { hosts: hosts.length, raised, told, notSent }
}

/** Sends a host's untold items, still red, in one email */
async function tellHost(h: { id: string, name: string, slug: string }, red: Set<string>, now: Date): Promise<{ told: number, notSent: number }> {
  const db = getAdminDB()
  const untold = await db.select().from(lateAlert)
    .where(and(eq(lateAlert.organizationId, h.id), isNull(lateAlert.notifiedAt)))
    .orderBy(lateAlert.createdAt).limit(500)
  if (!untold.length) return { told: 0, notSent: 0 }
  const mark = (ids: string[], set: Partial<typeof lateAlert.$inferInsert>) => ids.length
    ? db.update(lateAlert).set(set).where(and(eq(lateAlert.organizationId, h.id), inArray(lateAlert.id, ids), isNull(lateAlert.notifiedAt)))
    : Promise.resolve()
  const sorted = sortUntold(untold, red)
  const stale = sorted.stale.map(w => w.id)
  await mark(stale, { notifiedVia: 'none', notifiedAt: now, notifyError: 'No longer late when it was due to be told' })
  const waiting = sorted.send
  if (!waiting.length) return { told: 0, notSent: stale.length }
  if ((retryAfter.get(h.id) ?? 0) > now.getTime()) return { told: 0, notSent: stale.length }
  const ids = waiting.map(w => w.id)
  const to = attentionRecipients()
  const config = useRuntimeConfig()
  const base = String(config.public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/$/, '')
  const from = String(config.public.appNotifyEmail || process.env.NUXT_APP_NOTIFY_EMAIL || '')
  const items: LateAlert[] = waiting.map(w => ({ kind: w.kind, key: w.itemKey, code: w.bookingCode, what: w.what, due: w.due }))
  const msg = lateAlertMessage(h, items, base)
  const key = createHash('sha256').update([...ids].sort().join(',')).digest('hex').slice(0, 32)
  // The team's phones first (#715): once each, so a refused email tried again doesn't repeat them
  await alertTeam({ key: `late:${key}`, title: msg.subject, what: '', path: h.slug, base })
  if (!to.length || !from) {
    await mark(ids, { notifiedVia: 'none', notifiedAt: now, notifyError: 'No address to send from or to' })
    return { told: 0, notSent: stale.length + ids.length }
  }
  const res = await resendInstance.emails.send(
    { from: `${siteBrand().name} <${from}>`, to, subject: brandSubject(msg.subject), text: msg.text },
    { idempotencyKey: `late-${key}` }
  )
  if (res.error) {
    if ((res.error as { name?: string }).name === 'missing_api_key') {
      await mark(ids, { notifiedVia: 'none', notifiedAt: now, notifyError: String(res.error.message).slice(0, 300) })
      return { told: 0, notSent: stale.length + ids.length }
    }
    // Left untold: tried again in 15 minutes
    retryAfter.set(h.id, now.getTime() + RETRY_MS)
    await mark(ids, { notifyError: String(res.error.message).slice(0, 300) })
    console.error(`[late] email for ${h.slug} refused, trying again in 15 minutes: ${String(res.error.message).slice(0, 120)}`)
    return { told: 0, notSent: stale.length }
  }
  retryAfter.delete(h.id)
  await mark(ids, { notifiedVia: 'email', notifiedAt: now, notifyError: null })
  return { told: ids.length, notSent: stale.length }
}
