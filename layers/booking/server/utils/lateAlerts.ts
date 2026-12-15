import { and, eq, inArray, isNull } from 'drizzle-orm'
import { lateAlert, organization } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { resendInstance } from '~~/server/utils/drivers'
import { lateAlertMessage, lateAlerts, type LateAlert } from '../../shared/utils/lateAlerts'
import { attentionRecipients } from './attention'
import { todayForHost } from './staffBookings'

export const LATE_ALERT_QUEUE = 'today.late'

/**
 * Each minute, for every host: the Today items that are red now are stored
 * once each (#397, D129), and whatever hasn't been told yet goes out in one
 * email to the attention addresses (D83: NUXT_ATTENTION_EMAILS, else the
 * super admins), through the outbox (D88). Booking codes and what is late
 * only. Without an address or email set up, the items are marked so and not
 * retried; a refused send leaves them for the next run.
 */
export async function runLateAlerts(now = new Date()): Promise<{ hosts: number, raised: number, told: number }> {
  const db = getAdminDB()
  const hosts = await db.select({ id: organization.id, name: organization.name, slug: organization.slug }).from(organization).where(eq(organization.isHost, true))
  let raised = 0
  let told = 0
  for (const h of hosts) {
    const items = lateAlerts(await todayForHost(h.id, now))
    if (items.length) {
      const rows = await db.insert(lateAlert).values(items.map(i => ({ organizationId: h.id, itemKey: i.key, kind: i.kind, bookingCode: i.code, what: i.what.slice(0, 200), due: i.due })))
        .onConflictDoNothing({ target: [lateAlert.organizationId, lateAlert.itemKey] }).returning({ id: lateAlert.id })
      raised += rows.length
    }
    told += await tellHost(h, now)
  }
  return { hosts: hosts.length, raised, told }
}

/** Sends a host's untold items in one email; returns how many it told (or marked as not sendable) */
async function tellHost(h: { id: string, name: string, slug: string }, now: Date): Promise<number> {
  const db = getAdminDB()
  const waiting = await db.select().from(lateAlert)
    .where(and(eq(lateAlert.organizationId, h.id), isNull(lateAlert.notifiedAt)))
    .orderBy(lateAlert.createdAt).limit(50)
  if (!waiting.length) return 0
  const ids = waiting.map(w => w.id)
  const mark = (set: Partial<typeof lateAlert.$inferInsert>) =>
    db.update(lateAlert).set(set).where(and(eq(lateAlert.organizationId, h.id), inArray(lateAlert.id, ids)))
  const to = attentionRecipients()
  const config = useRuntimeConfig()
  const base = String(config.public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/$/, '')
  const from = String(config.public.appNotifyEmail || process.env.NUXT_APP_NOTIFY_EMAIL || '')
  if (!to.length || !from) {
    await mark({ notifiedVia: 'none', notifiedAt: now, notifyError: 'No address to send from or to' })
    return waiting.length
  }
  const items: LateAlert[] = waiting.map(w => ({ kind: w.kind, key: w.itemKey, code: w.bookingCode, what: w.what, due: w.due }))
  const msg = lateAlertMessage(h, items, base)
  const res = await resendInstance.emails.send(
    { from: `${config.public.appName || 'Senchi Experiences'} <${from}>`, to, subject: msg.subject, text: msg.text },
    { idempotencyKey: `late-${ids[0]}-${ids.length}` }
  )
  if (res.error) {
    if ((res.error as { name?: string }).name === 'missing_api_key') {
      await mark({ notifiedVia: 'none', notifiedAt: now, notifyError: String(res.error.message).slice(0, 300) })
      return waiting.length
    }
    // Left untold: the next run tries again
    await mark({ notifyError: String(res.error.message).slice(0, 300) })
    console.error(`[late] email for ${h.slug} refused: ${String(res.error.message).slice(0, 120)}`)
    return 0
  }
  await mark({ notifiedVia: 'email', notifiedAt: now, notifyError: null })
  return waiting.length
}
