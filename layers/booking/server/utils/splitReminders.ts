import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { booking, bookingPayer, groupMember, groupPlan, messageLog, payerReminder, payment, paymentRefund } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { notifyGuest, type DispatchResult, type Ledger } from '~~/server/utils/notify'
import { gsmText } from '~~/server/utils/sms'
import { receiptSettings } from '../../shared/utils/receipt'
import { splitDue } from '../../shared/utils/split'
import { changesOwedBack } from './changesOwedBack'
import { COLLECTING, nextNudge, nudgeAllowed, splitReminderMessage, roundDue, type ReminderRound } from '../../shared/utils/splitReminders'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { REMINDER_RULES } from '../../shared/utils/reminderRules'
import { getSplitSettings } from './splitSettings'
import { groupBooking, splitPaysOf } from './splitPayment'
import { BookingError } from './submitBooking'
import { template } from '../../../messaging/shared/utils/templates'

/**
 * Reminders to split payers who haven't paid (#102, D218): the automatic
 * rounds every five minutes (`remindSplitPayers()`) and an organiser's Remind
 * (`nudgePayers()`). Each goes once per payer, round and channel through the
 * guest message dispatcher (`notifyGuest()`): WhatsApp to the payer's phone
 * while it is on, SMS otherwise, the email as the copy where there is one (the
 * organiser's is the booking's contact), all through the outbox (D88). Logs and audit rows carry the
 * booking code, round and outcome, never a name, number or the text.
 */

export const SPLIT_REMINDER_QUEUE = 'booking.split_reminders'

type Db = ReturnType<typeof getAdminDB>
type BookingRow = typeof booking.$inferSelect
type PayerRow = typeof bookingPayer.$inferSelect

/** The payer_reminder rows as the dispatcher's ledger: a channel is claimed once (a failed or unconfigured one, or one left sending 10 minutes, again) */
export function reminderLedger(organizationId: string, bookingId: string, payerId: string, round: ReminderRound): Ledger {
  const db = getAdminDB()
  return {
    async claim(channel) {
      const [fresh] = await db.insert(payerReminder).values({ organizationId, bookingId, payerId, round, channel })
        .onConflictDoNothing({ target: [payerReminder.payerId, payerReminder.round, payerReminder.channel] }).returning({ id: payerReminder.id })
      if (fresh) return { claimed: true }
      const again = (await db.execute(sql`
        update payer_reminder set status = 'sending', error = null, updated_at = now()
        where payer_id = ${payerId}::uuid and round = ${round} and channel = ${channel}
          and (status in ('failed', 'not_configured') or (status = 'sending' and updated_at < now() - interval '10 minutes'))
        returning id`)).rows[0]
      if (again) return { claimed: true }
      const [now] = await db.select({ status: payerReminder.status }).from(payerReminder)
        .where(and(eq(payerReminder.payerId, payerId), eq(payerReminder.round, round), eq(payerReminder.channel, channel))).limit(1)
      return { claimed: false, status: now?.status ?? 'sending' }
    },
    async mark(channel, status, extra = {}) {
      await db.update(payerReminder).set({ status, ...extra })
        .where(and(eq(payerReminder.payerId, payerId), eq(payerReminder.round, round), eq(payerReminder.channel, channel)))
    },
    /**
     * Else the round looks as if it never went: taken up again every run, the
     * last one never due, and Remind's gap not kept (#830, D373). A text
     * refused before isn't tried again, so its row goes.
     */
    async noteWhatsApp(status) {
      await db.transaction(async (tx) => {
        await tx.insert(payerReminder).values({ organizationId, bookingId, payerId, round, channel: 'whatsapp', status, sentAt: status === 'sent' ? new Date() : null })
          .onConflictDoNothing({ target: [payerReminder.payerId, payerReminder.round, payerReminder.channel] })
        await tx.delete(payerReminder).where(and(eq(payerReminder.payerId, payerId), eq(payerReminder.round, round), eq(payerReminder.channel, 'sms'), eq(payerReminder.status, 'failed')))
      })
    }
  }
}

/**
 * The reminders WhatsApp took and then didn't deliver, with no way to text
 * them instead (a number outside Ghana that isn't on WhatsApp): nobody has
 * them, though payer_reminder says they went. As `<payer>:<round>`.
 */
async function undelivered(bookingId: string): Promise<Set<string>> {
  const rows = await getAdminDB().select({ subject: messageLog.subject }).from(messageLog).where(and(
    eq(messageLog.bookingId, bookingId), eq(messageLog.kind, 'split_reminder'), eq(messageLog.channel, 'whatsapp'), eq(messageLog.status, 'failed'),
    sql`(${messageLog.cover} in ('not_configured', 'no_address') or (${messageLog.cover} is null and ${messageLog.coverText} is null))`))
  return new Set(rows.map(r => r.subject))
}

interface Context {
  b: BookingRow
  groupCode: string
  organiserName: string | null
}

/**
 * What became of one reminder: `reached`, a channel has it (or the outbox held
 * it, D88); `unreachable`, there is no way to this payer; `refused`, every
 * channel with a way to them said no for now, so nothing went (#928, D399).
 */
type Got = 'reached' | 'unreachable' | 'refused'

/** Sends one round to one payer: the log line, and what became of it. Never throws: a refusal is kept on its ledger row, and an automatic round is tried again on the next run */
async function sendOne(ctx: Context, p: PayerRow, round: ReminderRound, amountPesewas: number, deposit: boolean, from: string | null): Promise<{ line: string, got: Got }> {
  const s = receiptSettings()
  const { splitLastHours } = await rulesNow(REMINDER_RULES)
  const smsMissing = s.missing.filter(m => m !== 'NUXT_APP_NOTIFY_EMAIL')
  const msg = s.base
    ? splitReminderMessage({
        round,
        brand: s.brand,
        firstName: p.isOrganiser ? ctx.organiserName : p.name,
        organiserName: from ?? ctx.organiserName,
        code: ctx.b.code,
        tripDate: ctx.b.onDate,
        amountPesewas,
        deposit,
        deadline: ctx.b.holdExpiresAt,
        balanceDueDate: ctx.b.balanceDueDate,
        link: `${s.base}/g/${ctx.groupCode}`,
        quote: ctx.b.status === 'quoted',
        balance: !COLLECTING.includes(ctx.b.status),
        lastHours: splitLastHours
      })
    : null
  const r = await notifyGuest({
    kind: 'split_reminder',
    subject: `${p.id}:${round}`,
    booking: { id: ctx.b.id, code: ctx.b.code, contactEmail: ctx.b.contactEmail, contactPhone: ctx.b.contactPhone },
    payer: { isOrganiser: p.isOrganiser, email: p.email, phone: p.phone },
    ledger: reminderLedger(ctx.b.organizationId, ctx.b.id, p.id, round),
    content: {
      email: () => s.missing.length || !msg ? { missing: s.missing } : { subject: msg.subject, text: msg.text, from: `${s.brand.name} <${s.from}>`, idempotencyKey: `reminder-${p.id}-${round}` },
      sms: () => smsMissing.length || !msg ? { missing: smsMissing } : { text: gsmText(msg.sms), label: `Reminder for ${ctx.b.code}` },
      whatsapp: () => msg ? template('split_reminder', [msg.whatsapp.trip, msg.whatsapp.amount, msg.whatsapp.by, msg.whatsapp.note], { link: ctx.groupCode }) : null
    }
  }).catch((err: Error) => ({ summary: `reminder failed: ${String(err.message).slice(0, 80)}`, outcomes: null }))
  return { line: `P${p.number} ${round}: ${r.summary}`, got: r.outcomes ? gotOf(r.outcomes) : await refusedOr(p.id, round) }
}

/** Unreachable only when every channel had no route or address, or WhatsApp refused the number and nothing stood in for it */
function gotOf(outcomes: DispatchResult['outcomes']): Got {
  const tried = Object.entries(outcomes).filter(([, o]) => o !== 'skipped')
  return tried.every(([c, o]) => o === 'not_configured' || o === 'no_address' || (c === 'whatsapp' && o === 'failed')) ? 'unreachable' : 'reached'
}

/** The dispatcher gave up for now, after every channel had its turn: a refused text beside an email that went still reached them, and so may one left `sending` */
async function refusedOr(payerId: string, round: ReminderRound): Promise<Got> {
  const rows = await getAdminDB().select({ status: payerReminder.status }).from(payerReminder).where(and(eq(payerReminder.payerId, payerId), eq(payerReminder.round, round)))
  return rows.some(r => ['sent', 'held', 'sending'].includes(r.status)) ? 'reached' : 'refused'
}

async function contextOf(db: Db, b: BookingRow): Promise<Context | null> {
  if (!b.groupPlanId) return null
  const [g] = await db.select({ code: groupPlan.code }).from(groupPlan).where(eq(groupPlan.id, b.groupPlanId)).limit(1)
  if (!g) return null
  const [first] = await db.select({ firstName: groupMember.firstName }).from(bookingPayer)
    .innerJoin(groupMember, eq(groupMember.id, bookingPayer.groupMemberId))
    .where(and(eq(bookingPayer.bookingId, b.id), eq(bookingPayer.number, 1))).limit(1)
  return { b, groupCode: g.code, organiserName: first?.firstName ?? null }
}

/** Each payer's row and what they are asked for now */
async function dueNow(db: Db, b: BookingRow) {
  const payers = await db.select().from(bookingPayer).where(eq(bookingPayer.bookingId, b.id)).orderBy(asc(bookingPayer.number))
  const payments = await db.select().from(payment).where(eq(payment.bookingId, b.id))
  const refunds = await db.select().from(paymentRefund).where(eq(paymentRefund.bookingId, b.id))
  const due = splitDue(b, splitPaysOf(b), payers, payments, [...refunds, ...await changesOwedBack(db, b.id)], (await getSplitSettings()).minSharePesewas)
  return { payers, due }
}

/**
 * Every five minutes: the automatic rounds (`roundDue()`) for split bookings
 * still collecting before their deadline, and splits paid by deposit whose
 * balance date is within a week. One log line per message, no contacts.
 */
export async function remindSplitPayers(now = new Date()): Promise<string[]> {
  const db = getAdminDB()
  const timings = await rulesNow(REMINDER_RULES)
  const day = now.toISOString().slice(0, 10)
  const rows = await db.select().from(booking).where(sql`${booking.split} is not null and ${booking.groupPlanId} is not null and (
    (${inArray(booking.status, COLLECTING)} and ${booking.holdExpiresAt} > ${now.toISOString()}::timestamptz)
    or (${booking.status} in ('confirmed', 'balance_due') and ${booking.balanceDueDate} between ${day}::date and (${day}::date + 7)))`).limit(500)
  const out: string[] = []
  for (const b of rows) {
    const ctx = await contextOf(db, b)
    if (!ctx) continue
    const { payers, due } = await dueNow(db, b)
    const sent = await db.select({ payerId: payerReminder.payerId, round: payerReminder.round, createdAt: payerReminder.createdAt, status: payerReminder.status }).from(payerReminder).where(eq(payerReminder.bookingId, b.id))
    for (const p of payers) {
      const now_ = due.rows.find(r => r.id === p.id)?.nowPesewas ?? 0
      const mine = sent.filter(s => s.payerId === p.id)
      // A round whose channel the provider refused is tried again on the next runs for six hours (the ledger sends only what failed),
      // then counts as done; one not configured counts as done at once, so a missing setting isn't tried every five minutes
      const fresh = (s: { createdAt: Date }) => now.getTime() - s.createdAt.getTime() < 6 * 3_600_000
      const retry = mine.find(s => !s.round.startsWith('nudge:') && s.status === 'failed' && fresh(s))
      const rounds = new Set(mine.filter(s => s.status !== 'failed' || !fresh(s)).map(s => s.round))
      const startAt = mine.filter(s => s.round === 'start').reduce<Date | null>((a, s) => !a || s.createdAt < a ? s.createdAt : a, null)
      const round = retry && now_ > 0 && p.status === 'due' ? retry.round as ReminderRound : roundDue({ status: b.status, split: b.split, deadline: b.holdExpiresAt, pays: splitPaysOf(b), balanceDueDate: b.balanceDueDate }, { number: p.number, isOrganiser: p.isOrganiser, status: p.status, nowPesewas: now_ }, rounds, startAt, now, timings)
      if (!round) continue
      out.push(`${b.code} ${(await sendOne(ctx, p, round, now_, due.phase === 'deposit', null)).line}`)
    }
  }
  return out
}

/**
 * An organiser's Remind (#102, D218): payer `number`, or everyone with
 * something due now (`'all'`), gets a reminder now, from the organiser by
 * first name. Each payer at most once every six hours (409 with the time,
 * or skipped for `'all'`). One the provider refused isn't "sent": the
 * organiser is told it didn't go and can try again at once (#928, D399).
 * Only while the shares are being collected.
 * Audited with the payers' numbers, never a name.
 */
export async function nudgePayers(groupId: string, who: number | 'all', by: { id: string, firstName: string }, now = new Date()) {
  const db = getAdminDB()
  const b = await groupBooking(db, groupId)
  if (!b?.split) throw new BookingError(409, 'The booking isn\'t split.')
  const collecting = COLLECTING.includes(b.status) ? !!b.holdExpiresAt && b.holdExpiresAt.getTime() > now.getTime() : splitPaysOf(b) === 'deposit' && ['confirmed', 'balance_due'].includes(b.status)
  if (!collecting) throw new BookingError(409, 'Nothing is being collected now: the booking is paid, or its time to pay ran out.')
  const ctx = await contextOf(db, b)
  if (!ctx) throw new BookingError(409, 'The booking isn\'t a group\'s.')
  const timings = await rulesNow(REMINDER_RULES)
  const { payers, due } = await dueNow(db, b)
  const targets = payers.filter(p => p.status === 'due' && (due.rows.find(r => r.id === p.id)?.nowPesewas ?? 0) > 0 && p.groupMemberId !== by.id && (who === 'all' || p.number === who))
  if (who !== 'all' && !targets.length) throw new BookingError(409, 'They have nothing to pay now.')
  const sent: number[] = []
  const later: string[] = []
  const unreachable: string[] = []
  const refused: string[] = []
  const lost = await undelivered(b.id)
  for (const p of targets) {
    const rows = await db.select({ round: payerReminder.round, channel: payerReminder.channel, createdAt: payerReminder.createdAt, status: payerReminder.status }).from(payerReminder).where(eq(payerReminder.payerId, p.id))
    // Only a reminder that went (or the outbox held) counts towards the gap (six hours by default)
    const last = rows.filter(r => r.round.startsWith('nudge:') && !(r.channel === 'whatsapp' && lost.has(`${p.id}:${r.round}`)) && ['sent', 'held', 'sending'].includes(r.status)).reduce<Date | null>((a, r) => !a || r.createdAt > a ? r.createdAt : a, null)
    const ok = nudgeAllowed(last, now, timings)
    if (!ok.ok) {
      if (who !== 'all') throw new BookingError(409, `${p.name ?? 'They'} had a reminder from the organisers in the last ${timings.splitNudgeGapHours === 1 ? 'hour' : `${timings.splitNudgeGapHours} hours`}. You can remind them again after ${ok.at.toISOString().slice(11, 16)}.`, { at: ok.at.toISOString() })
      later.push(String(p.number))
      continue
    }
    const round = `nudge:${nextNudge(rows.map(r => r.round))}` as ReminderRound
    const r = await sendOne(ctx, p, round, due.rows.find(r => r.id === p.id)!.nowPesewas, due.phase === 'deposit', by.firstName)
    console.log(`[split-reminders] ${b.code} ${r.line}`)
    if (r.got === 'reached') sent.push(p.number)
    else (r.got === 'refused' ? refused : unreachable).push(p.name ?? 'Guest')
  }
  await logAuditEvent({ category: 'booking', action: 'booking.payers_reminded', targetType: 'booking', targetId: b.code, details: JSON.stringify({ payers: sent, skipped: later.length, unreachable: unreachable.length, ...(refused.length ? { refused: refused.length } : {}), by: by.id.slice(0, 8) }) })
  // A number with no way to it (outside Ghana while WhatsApp is off, or not on it) and no email: say so rather than "sent"
  if (who !== 'all' && unreachable.length) throw new BookingError(409, `${unreachable[0]} couldn't be reached: there's no way to text their number yet. Tell them yourself.`)
  // No job sends an organiser's reminder later, so they are told, and nothing keeps them from trying again now (#928, D399)
  if (who !== 'all' && refused.length) throw new BookingError(409, `The reminder to ${refused[0]} didn't go just now. Try again in a minute, or tell them yourself.`)
  return { sent: sent.length, skipped: later.length, unreachable, refused }
}

/**
 * For the organisers' view: when each payer was last reminded (any round, a
 * channel that went or was held), and the payers no reminder can reach
 * (every row had no route or address, or WhatsApp didn't deliver it and no
 * text could go: a number outside Ghana that isn't on WhatsApp)
 */
export async function lastReminded(bookingId: string): Promise<{ at: Map<string, Date>, unreachable: Set<string> }> {
  const all = await getAdminDB().select({ payerId: payerReminder.payerId, round: payerReminder.round, channel: payerReminder.channel, status: payerReminder.status, createdAt: payerReminder.createdAt }).from(payerReminder)
    .where(eq(payerReminder.bookingId, bookingId))
  const lost = all.some(r => r.channel === 'whatsapp') ? await undelivered(bookingId) : new Set<string>()
  const rows = all.map(r => r.channel === 'whatsapp' && lost.has(`${r.payerId}:${r.round}`) ? { ...r, status: 'no_address' } : r)
  const at = new Map<string, Date>()
  const reached = new Set<string>()
  for (const r of rows) {
    if (!['not_configured', 'no_address'].includes(r.status)) reached.add(r.payerId)
    if (['sent', 'held', 'sending'].includes(r.status) && (!at.get(r.payerId) || r.createdAt > at.get(r.payerId)!)) at.set(r.payerId, r.createdAt)
  }
  return { at, unreachable: new Set(rows.map(r => r.payerId).filter(id => !reached.has(id))) }
}
