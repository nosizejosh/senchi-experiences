import { and, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm'
import { booking, payment, paymentRefund, pushReminder, pushSubscription, theme } from '~~/server/database/schema'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { getAdminDB } from '~~/server/utils/db-admin'
import { pushAllowed, pushHeldLine, pushSettings, sendPush } from '~~/server/utils/push'
import { bookingMoney, tripMoney, tripTotal } from '../../shared/utils/payments'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { reminderText, remindersDue, type PushReminderKind, type ReminderBooking } from '../../shared/utils/pushReminder'
import { REMINDER_RULES } from '../../shared/utils/reminderRules'
import { owedBackPesewas } from './changesOwedBack'
import { bookingToken } from './bookingLink'
import { linkKeep } from './retentionPeriods'
import { transfersPesewas } from './transfers'

export const PUSH_REMINDER_QUEUE = 'push.reminders'

/** An ended phone keeps nothing: its push address and keys are cleared, so turning it on again makes a new row */
export const endedPhone = (why: 'gone' | 'off') => ({ endpoint: sql`'ended:' || ${pushSubscription.id}::text`, p256dh: '', auth: '', endedAt: new Date(), endedWhy: why })

const plusDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/**
 * Every hour in daylight (08:00–20:00 Ghana time by default; System →
 * Reminders, #660, D274), the push reminders due
 * today (#246, D149) go to each phone that asked for them on the booking
 * page. Each reminder is claimed once per booking, kind and date in
 * `push_reminder` (new, or failed), so a second run or server sends nothing.
 * One left `sending` by a crash may have gone, so it is never sent again: a
 * missed reminder is better than two. Through the outbox (D88): held
 * unless messages are live or the booking's contact is on the allowlist. A
 * phone the push service says is gone (404, 410) is ended. One audit row per
 * reminder; logs carry the booking code and kind only.
 */
export async function runPushReminders (now = new Date()): Promise<{ due: number, sent: number, held: number, notSent: number } | { skipped: string }> {
  const rules = await rulesNow(REMINDER_RULES)
  const minute = now.getUTCHours() * 60 + now.getUTCMinutes()
  if (minute < rules.pushFrom || minute >= rules.pushUntil) return { skipped: 'outside daylight hours' }
  const db = getAdminDB()
  const today = now.toISOString().slice(0, 10)
  const last = plusDays(today, rules.pushDaysAhead)

  // Only bookings with a phone still subscribed, and a trip or balance date in the next few days
  const rows = await db.select({
    id: booking.id, organizationId: booking.organizationId, code: booking.code, status: booking.status, onDate: booking.onDate,
    balanceDueDate: booking.balanceDueDate, totalPesewas: booking.totalPesewas, onCreditAt: booking.onCreditAt, contactEmail: booking.contactEmail, contactPhone: booking.contactPhone,
    themeName: theme.name
  }).from(booking).innerJoin(theme, eq(theme.id, booking.themeId))
    .where(and(
      sql`exists (select 1 from push_subscription s where s.booking_id = ${booking.id} and s.ended_at is null)`,
      or(and(gte(booking.onDate, today), lte(booking.onDate, last)), and(gte(booking.balanceDueDate, today), lte(booking.balanceDueDate, last)))
    ))
  if (!rows.length) return { due: 0, sent: 0, held: 0, notSent: 0 }

  const ids = rows.map(r => r.id)
  const [payments, refunds] = await Promise.all([
    db.select().from(payment).where(inArray(payment.bookingId, ids)),
    db.select().from(paymentRefund).where(inArray(paymentRefund.bookingId, ids))
  ])
  const settings = pushSettings()
  let due = 0
  let sent = 0
  let held = 0
  let notSent = 0
  for (const b of rows) {
    try {
      const trip = tripMoney(payments.filter(p => p.bookingId === b.id), refunds.filter(r => r.bookingId === b.id))
      const money = bookingMoney(trip.payments, trip.refunds)
      // A booking on credit: bank transfers count as paid (#583, D254)
      const rb: ReminderBooking = { code: b.code, status: b.status, onDate: b.onDate, balanceDueDate: b.balanceDueDate, totalPesewas: tripTotal(b), netPesewas: money.netPesewas + (b.onCreditAt ? await transfersPesewas(db, b.id) - money.refundPendingPesewas : 0) - await owedBackPesewas(db, b.id), themeName: b.themeName }
      for (const r of remindersDue(rb, today, rules.pushDaysAhead)) {
        due++
        const outcome = await sendReminder(b, rb, r.kind, r.dueOn, today, settings.missing)
        if (outcome === 'sent') sent++
        else if (outcome === 'held') held++
        else if (outcome !== 'taken') notSent++
      }
    }
    catch (err) {
      // One booking's trouble never stops the others
      console.error(`[push] ${b.code}: ${(err as Error).message}`)
    }
  }
  return { due, sent, held, notSent }
}

type Row = { id: string, organizationId: string, code: string, onDate: string, contactEmail: string | null, contactPhone: string | null }

async function sendReminder (b: Row, rb: ReminderBooking, kind: PushReminderKind, dueOn: string, today: string, missing: string[]) {
  const db = getAdminDB()
  const [fresh] = await db.insert(pushReminder).values({ organizationId: b.organizationId, bookingId: b.id, kind, dueOn })
    .onConflictDoNothing({ target: [pushReminder.bookingId, pushReminder.kind, pushReminder.dueOn] }).returning({ id: pushReminder.id })
  const claimed = fresh ?? (await db.execute(sql`
    update push_reminder set status = 'sending', error = null, updated_at = now()
    where booking_id = ${b.id}::uuid and kind = ${kind} and due_on = ${dueOn}::date
      and status = 'failed'
    returning id`)).rows[0] as { id: string } | undefined
  if (!claimed) return 'taken'
  const finish = async (status: 'sent' | 'held' | 'none' | 'failed', phones: number, count: number, error: string | null) => {
    await db.update(pushReminder).set({ status, sent: count, error }).where(eq(pushReminder.id, claimed.id))
    await logAuditEvent({
      category: 'messages',
      action: `push_${kind}`,
      targetType: 'booking',
      targetId: b.id,
      status: status === 'sent' ? 'success' : status === 'held' ? 'held' : 'failure',
      details: JSON.stringify({ code: b.code, dueOn, phones, sent: count, outcome: status, ...(error ? { error } : {}) })
    })
    return status
  }

  const subs = await db.select().from(pushSubscription).where(and(eq(pushSubscription.bookingId, b.id), isNull(pushSubscription.endedAt)))
  if (!subs.length) return finish('none', 0, 0, 'No phone is subscribed any more')
  if (missing.length) return finish('failed', subs.length, 0, `Not set: ${missing.join(', ')}`)
  const label = `${kind === 'trip' ? 'Trip' : 'Balance'} reminder for ${b.code}`
  if (!pushAllowed({ email: b.contactEmail, phone: b.contactPhone })) {
    console.log(pushHeldLine(label, subs.length))
    return finish('held', subs.length, 0, 'Held by the outbox: NUXT_MESSAGES_LIVE is off')
  }

  const msg = reminderText(kind, rb, today, `/booking/${b.code}?token=${encodeURIComponent(bookingToken(b.id, b.onDate, await linkKeep()))}`)
  let count = 0
  let gone = 0
  let lastError: string | null = null
  for (const s of subs) {
    const r = await sendPush({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }, msg, { email: b.contactEmail, phone: b.contactPhone })
    if (r.status === 'sent') count++
    else {
      lastError = r.error
      if (r.status === 'gone') {
        gone++
        await db.update(pushSubscription).set(endedPhone('gone')).where(eq(pushSubscription.id, s.id))
      }
    }
  }
  // Sent to at least one phone is sent; every phone gone is none; otherwise the next hour tries again
  return finish(count ? 'sent' : gone === subs.length ? 'none' : 'failed', subs.length, count, count ? null : lastError)
}
