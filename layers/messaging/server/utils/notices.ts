import { and, eq, inArray, sql } from 'drizzle-orm'
import { booking, messageLog, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { claimLog, sendTemplate, sendToPhone, type CoverTimes, type LogTarget } from '~~/server/utils/messageLog'
import { MessageRetry, notifyGuest, type Ledger } from '~~/server/utils/notify'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { gsmText } from '~~/server/utils/sms'
import { whatsappOn, whatsappSettings } from '~~/server/utils/whatsapp'
import { bookingToken } from '../../../booking/server/utils/bookingLink'
import { linkKeep } from '../../../booking/server/utils/retentionPeriods'
import { mayHaveHeard } from '../../../booking/server/utils/heard'
import { liveStops } from '../../../booking/server/utils/liveTrip'
import { trace } from '../../../activity/server/utils/trace'
import { leftFor } from '../../../booking/server/utils/owed'
import { toPartnerPesewas } from '../../../booking/shared/utils/partnerPortal'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { REMINDER_RULES } from '../../../booking/shared/utils/reminderRules'
import { meetPoint } from '../../../booking/shared/utils/tripCard'
import { isQuiet } from '../../../themes/shared/utils/occasions'
import { gateSentence } from '../../../gates/shared/utils/gate'
import { guestNotice, type GuestNotice, type NoticeKind } from '../../shared/utils/guestMessages'
import { MESSAGE_RULES, type MessageRules } from '../../shared/utils/messageRules'
import { inDaylight, morningDue, reminderDue } from '../../shared/utils/noticeTimes'
import { partnerNotice, type PartnerNoticeKind, type PartnerStopWords } from '../../shared/utils/partnerMessages'

/**
 * The messages that came with WhatsApp (#43, D300), each minute while it is
 * on: a booking received and confirmed, balances, reminders, the morning of
 * the trip and How was it? for guests; new bookings, a reminder a day before
 * and cancellations for partners. While WhatsApp is off this does nothing
 * at all, so nobody gets a text or email they didn't get before.
 *
 * What happened to a booking is read from its audit rows of the last two
 * hours, so the money code sends nothing itself and switching WhatsApp on
 * never writes to people about old bookings.
 */
const EVENT_HOURS = 2
/** A message refused by one channel is tried again after this long */
const TRY_AGAIN_MS = 10 * 60_000
/** Sent in one run of one part; the rest go the minute after. Counted after those already told are left out, so a busy week never hides one */
const PER_RUN = 200
/** Looked at in one run: far more than a day's trips, so a query can't run away */
const LOOK_AT = 5000

type Booking = typeof booking.$inferSelect

const STANDING = sql`status in ('confirmed', 'balance_due', 'paid')`

/** A failure for the log: the database's own words, never the query with its values */
const whyOf = (err: unknown) => String((err as { cause?: Error })?.cause?.message ?? (err as Error)?.message ?? err).split('\n')[0]!.slice(0, 160)

const plusDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** message_log as the dispatcher's ledger for SMS and email: these kinds have no other */
export function logLedger(t: LogTarget): Ledger {
  return {
    async claim(channel) {
      const c = await claimLog(t, channel)
      return c.claimed !== null ? { claimed: true } : { claimed: false, status: c.status }
    },
    async mark(channel, status, extra = {}) {
      await getAdminDB().update(messageLog).set({ status, providerId: extra.providerId ?? null, error: extra.error ?? null, sentAt: extra.sentAt ?? null })
        .where(and(eq(messageLog.kind, t.kind), eq(messageLog.subject, t.subject), eq(messageLog.channel, channel)))
    }
  }
}

/** Of these, the ones not told yet, or with a channel that may be tried again now: one query, however many there are */
export async function toTell<T extends { subject: string }>(kind: string, all: T[], now: Date): Promise<T[]> {
  if (!all.length) return []
  const rows = await getAdminDB().select({ subject: messageLog.subject, channel: messageLog.channel, status: messageLog.status, retry: messageLog.retry, cover: messageLog.cover, at: messageLog.updatedAt }).from(messageLog).where(and(eq(messageLog.kind, kind), inArray(messageLog.subject, all.map(x => x.subject))))
  const told = Map.groupBy(rows, r => r.subject)
  return all.filter(x => !told.has(x.subject) || told.get(x.subject)!.some(r => now.getTime() - r.at.getTime() > TRY_AGAIN_MS && (r.status === 'sending' || (r.status === 'failed' && (r.channel === 'whatsapp' ? r.retry && !r.cover : true))))).slice(0, PER_RUN)
}

async function meetOf(b: Booking, now: Date): Promise<GuestNotice['meet']> {
  const stops = await liveStops({ id: b.id, onDate: b.onDate, nights: b.nights, organizationId: b.organizationId }, { withPhones: true, driversAt: now })
  const first = stops.find(s => s.date === b.onDate)
  const meet = meetPoint(stops.filter(s => s.date === b.onDate).map(s => ({ product: '', time: s.time, label: s.label, date: s.date, day: 0, place: s.place, transfer: s.transfer, at: s.at, gate: s.gate })))
  const { base } = receiptSettings()
  const own = meet?.pickup && first?.driver ? { ...first.driver, line: first.lineId } : null
  return meet ? { time: meet.time, place: meet.place, pickup: meet.pickup, gate: meet.gate ? { words: gateSentence(meet.gate.view), short: gateSentence({ ...meet.gate.view, look: null }), link: meet.gate.path ? `${base}${meet.gate.path}` : null } : null, driver: meet.pickup ? first?.who ?? null : null, phone: meet.pickup ? first?.phone ?? null : null, own } : null
}

/** `more` is worked out only for a message that is going */
async function tellGuest(b: Booking, kind: NoticeKind, subject: string, more: () => Partial<GuestNotice> | Promise<Partial<GuestNotice>>, now: Date, went?: () => Promise<unknown>): Promise<string | null> {
  const db = getAdminDB()
  if (b.forgottenAt || !(await toTell(kind, [{ subject }], now)).length) return null
  const s = receiptSettings()
  const [t] = await db.select({ name: theme.name }).from(theme).where(eq(theme.slug, b.themeSlug)).limit(1)
  const m = guestNotice({ kind, brand: s.brand, code: b.code, link: `${s.base}/booking/${b.code}?token=${encodeURIComponent(bookingToken(b.id, b.onDate, await linkKeep()))}`, occasion: t?.name ?? 'Your day', theme: b.themeSlug, date: b.onDate, guests: b.guests, today: now.toISOString().slice(0, 10), ...await more() })
  const target: LogTarget = { bookingId: b.id, code: b.code, audience: 'guest', kind, subject }
  const onlyWhatsApp = kind === 'review_request'
  if (onlyWhatsApp) {
    if (!b.contactPhone) return null
    const r = await sendTemplate(target, b.contactPhone, m.template, null)
    return `${kind} for ${b.code}: whatsapp ${r.outcome}`
  }
  const smsMissing = s.missing.filter(x => x !== 'NUXT_APP_NOTIFY_EMAIL')
  try {
    const { summary, outcomes } = await notifyGuest({
      kind,
      subject,
      booking: { id: b.id, code: b.code, contactEmail: b.contactEmail, contactPhone: b.contactPhone },
      payer: { isOrganiser: true, email: null, phone: null },
      ledger: logLedger(target),
      content: {
        whatsapp: () => m.template,
        sms: () => smsMissing.length ? { missing: smsMissing } : { text: gsmText(m.sms), label: `${kind} for ${b.code}` },
        email: () => s.missing.length ? { missing: s.missing } : { subject: m.subject, text: m.text, from: `${s.brand.name} <${s.from}>`, idempotencyKey: `${kind}-${subject}` }
      }
    })
    // Only once a channel has it: a refusal told nobody anything
    if (Object.values(outcomes).some(o => o === 'sent' || o === 'unclear' || o === 'held')) await went?.()
    return summary
  }
  catch (err) {
    if (err instanceof MessageRetry) return err.message
    throw err
  }
}

interface PartnerRow { id: string, booking_id: string, code: string, label: string, on_date: string, start_time: string | null, units: number | null, unit_label: string | null, unit_net_pesewas: number | null, slug: string, phone: string | null, surprise: boolean }

async function tellPartner(r: PartnerRow, kind: PartnerNoticeKind, subject: string, now: Date): Promise<string | null> {
  if (!(await toTell(kind, [{ subject }], now)).length) return null
  const s = receiptSettings()
  const stop: PartnerStopWords = { lineId: r.id, code: r.code, label: r.label, onDate: r.on_date, startTime: r.start_time ?? '', units: r.units, unitLabel: r.unit_label, toPartnerPesewas: toPartnerPesewas(r.units, r.unit_net_pesewas), surprise: r.surprise, slug: r.slug }
  const support = `+${String(useRuntimeConfig().public.supportWhatsapp || '').replace(/\D/g, '')}`
  const m = partnerNotice(kind, stop, { brand: s.brand, support, base: s.base })
  const target: LogTarget = { bookingId: r.booking_id, code: r.code, audience: 'partner', kind, subject, lineId: r.id }
  const got = await sendToPhone(target, r.phone, m.template, m.sms)
  return `${kind} for ${r.code}: ${got.channel} ${got.outcome}`
}

const PARTNER_FIELDS = sql`l.id, b.id as booking_id, b.code, l.label, l.on_date::text as on_date, l.start_time, l.units, l.unit_label, l.unit_net_pesewas, p.slug, pp.whatsapp_contact as phone,
  exists (select 1 from group_plan gp where gp.id = b.group_plan_id and gp.surprise is not null) as surprise`
const PARTNER_FROM = sql`booking_line l join booking b on b.id = l.booking_id join organization p on p.id = l.supplier_organization_id and p.is_partner and p.id <> b.organization_id left join partner_profile pp on pp.organization_id = p.id`

/** What just happened: bookings received, confirmed and cancelled in the last two hours */
async function events({ now }: Clock): Promise<Array<string | null>> {
  const db = getAdminDB()
  const rows = (await db.execute(sql`
    select code, action, "from" from (
    select distinct on (booking_id, action) booking_code as code, action, facts->>'from' as "from", at from activity_event
    where at > ${now.toISOString()}::timestamptz - make_interval(hours => ${EVENT_HOURS}) and booking_id is not null
      and action in ('booking.submitted', 'booking.awaiting_partner', 'booking.confirmed', 'booking.cancelled')
    order by booking_id, action, at desc) e order by at desc limit ${LOOK_AT}`)).rows as Array<{ code: string, action: string, from: string | null }>
  if (!rows.length) return []
  const out: Array<string | null> = []
  const bookings = await db.select().from(booking).where(inArray(booking.code, [...new Set(rows.map(r => r.code))]))
  for (const b of bookings) {
    const mine = rows.filter(r => r.code === b.code)
    const had = (a: string) => mine.find(r => r.action === a)
    if (b.status === 'requested' && had('booking.submitted')) out.push(await tellGuest(b, 'booking_received', b.id, () => ({ waitingFor: 'quote' }), now))
    if (b.status === 'awaiting_partner' && had('booking.awaiting_partner')) out.push(await tellGuest(b, 'booking_received', `${b.id}:paid`, () => ({ waitingFor: 'partner' }), now))
    // A reversed bank transfer puts a paid booking back to confirmed (D254): it was booked already
    const confirmed = had('booking.confirmed')
    if (['confirmed', 'balance_due', 'paid'].includes(b.status) && confirmed && confirmed.from !== 'paid') {
      out.push(await tellGuest(b, 'booking_confirmed', b.id, async () => ({ meet: await meetOf(b, now) }), now))
    }
    if (['awaiting_partner', 'confirmed', 'balance_due', 'paid'].includes(b.status) && (had('booking.awaiting_partner') || confirmed)) {
      const lines = (await db.execute(sql`select ${PARTNER_FIELDS} from ${PARTNER_FROM} where b.id = ${b.id}::uuid and not l.asked and l.status in ('held', 'quoted', 'accepted')`)).rows as unknown as PartnerRow[]
      for (const l of lines) out.push(await tellPartner(l, 'partner_booking', l.id, now))
    }
    if (['cancelled', 'refunded'].includes(b.status) && had('booking.cancelled')) {
      // They were told a partner was confirming: a no, or no answer, is told too. Someone who cancelled knows
      if (['partner_declined', 'partner_timeout'].includes(b.cancelReason ?? '')) out.push(await tellGuest(b, 'booking_cancelled', b.id, () => ({}), now))
      // Only partners who had heard of it, and not the one whose no ended it
      const lines = (await db.execute(sql`select ${PARTNER_FIELDS} from ${PARTNER_FROM} where b.id = ${b.id}::uuid and l.status = 'cancelled' and l.swapped_at is null
        and (l.partner_notified_at is not null or l.answered_at is not null or ${mayHaveHeard(sql`l.id`, ['partner_booking', 'partner_ask', 'in_stay_partner'])})`)).rows as unknown as PartnerRow[]
      for (const l of lines) out.push(await tellPartner(l, 'partner_cancelled', l.id, now))
    }
  }
  return out
}

/** The hours and the day a run works in */
interface Clock { now: Date, today: string, minute: number, until: number, rules: MessageRules }

/** A guest's two reminders before the trip */
async function tripReminders({ now, today, rules }: Clock): Promise<Array<string | null>> {
  const out: Array<string | null> = []
  const trips = await getAdminDB().select().from(booking).where(sql`${STANDING} and on_date > ${today}::date and on_date <= ${plusDays(today, rules.tripFirstDays)}::date`)
    .orderBy(booking.onDate).limit(LOOK_AT)
  const due: Array<{ subject: string, b: Booking }> = []
  for (const b of trips) {
    const stage = reminderDue({ today, on: b.onDate, bookedOn: b.createdAt.toISOString().slice(0, 10), first: rules.tripFirstDays, second: rules.tripSecondDays })
    if (stage) due.push({ subject: `${b.id}:${b.onDate}:${stage}`, b })
  }
  for (const { subject, b } of await toTell('trip_reminder', due, now)) out.push(await tellGuest(b, 'trip_reminder', subject, async () => ({ meet: await meetOf(b, now) }), now))
  return out
}

/** A balance before it is due and on the day. Split payers have their own reminders (D218), and a company on credit its invoice (D254) */
async function balances({ now, today, rules }: Clock): Promise<Array<string | null>> {
  const db = getAdminDB()
  const out: Array<string | null> = []
  const rows = await db.select().from(booking).where(sql`status in ('confirmed', 'balance_due') and split is null and on_credit_at is null and total_pesewas is not null and balance_due_date >= ${today}::date and balance_due_date <= ${plusDays(today, rules.balanceDaysAhead)}::date`).orderBy(booking.balanceDueDate).limit(LOOK_AT)
  const waiting: Array<{ subject: string, b: Booking }> = []
  for (const b of rows) {
    const due = b.balanceDueDate!
    // One booked inside those days has just been told when the rest is due
    const stage = due === today ? 'day' : b.createdAt.toISOString().slice(0, 10) < plusDays(due, -rules.balanceDaysAhead) ? 'ahead' : null
    if (stage) waiting.push({ subject: `${b.id}:${due}:${stage}`, b })
  }
  for (const { subject, b } of await toTell('balance_due', waiting, now)) {
    // What checkout asks for (#918, D391)
    const left = (await leftFor(db, b)).leftPesewas ?? 0
    if (left > 0) out.push(await tellGuest(b, 'balance_due', subject, () => ({ leftPesewas: left, balanceDueDate: b.balanceDueDate }), now))
  }
  return out
}

/**
 * How was it?, by WhatsApp alone, with a button to the stars on the booking
 * page (#773, D372). Never after a quiet occasion (#885), and only when that
 * page has a stop to rate: `ratingsOf()` answers the same.
 */
async function reviews({ now, today, rules }: Clock): Promise<Array<string | null>> {
  if (rules.reviews !== 'on') return []
  const ended = plusDays(today, -rules.reviewDays)
  const rows = await getAdminDB().select().from(booking).where(sql`status in ('confirmed', 'balance_due', 'paid', 'completed') and on_date between ${plusDays(ended, -31)}::date and ${ended}::date
    and exists (select 1 from booking_line r where r.booking_id = "booking"."id" and r.product_id is not null and r.stay_order_id is null and r.status not in ('cancelled', 'declined'))
    and greatest(on_date + coalesce(nights, 0), (select max(l.on_date) from booking_line l where l.booking_id = "booking"."id" and l.status not in ('cancelled', 'declined'))) = ${ended}::date`).limit(LOOK_AT)
  const out: Array<string | null> = []
  for (const { b } of await toTell('review_request', rows.filter(b => !isQuiet(b.themeSlug)).map(b => ({ subject: b.id, b })), now)) out.push(await tellGuest(b, 'review_request', b.id, () => ({}), now))
  return out
}

/** Partners a day before. An all-day stop counts from 08:00; one booked inside the window has just been told */
async function partnersAhead({ now, rules }: Clock): Promise<Array<string | null>> {
  const starts = sql`(l.on_date + coalesce(nullif(l.start_time, ''), '08:00')::time) at time zone 'UTC'`
  const hours = sql`make_interval(hours => ${rules.partnerReconfirmHours})`
  const rows = (await getAdminDB().execute(sql`
    select ${PARTNER_FIELDS} from ${PARTNER_FROM}
    where b.status in ('confirmed', 'balance_due', 'paid') and l.status in ('held', 'quoted', 'accepted')
      and ${starts} between ${now.toISOString()}::timestamptz and ${now.toISOString()}::timestamptz + ${hours} and b.created_at < ${starts} - ${hours}
    order by l.on_date, l.start_time limit ${LOOK_AT}`)).rows as unknown as PartnerRow[]
  const out: Array<string | null> = []
  for (const { subject, l } of await toTell('partner_reconfirm', rows.map(l => ({ subject: `${l.id}:${l.on_date}:${l.start_time ?? ''}`, l })), now)) out.push(await tellPartner(l, 'partner_reconfirm', subject, now))
  return out
}

/** The morning of the trip, until it starts */
async function mornings({ now, today, minute, until, rules }: Clock): Promise<Array<string | null>> {
  const out: Array<string | null> = []
  const trips = await getAdminDB().select().from(booking).where(sql`${STANDING} and on_date = ${today}::date`).limit(LOOK_AT)
  for (const { subject, b } of await toTell('trip_today', trips.map(b => ({ subject: `${b.id}:${today}`, b })), now)) {
    const meet = await meetOf(b, now)
    if (!morningDue({ minute, starts: meet?.time ?? null, from: rules.tripTodayFrom, lead: rules.tripTodayLead, until })) continue
    // Which pick-up's driver it named, by its id alone (D402)
    const own = meet?.own
    out.push(await tellGuest(b, 'trip_today', subject, () => ({ meet }), now, own ? () => trace({ action: 'tripdays.driver_in_morning', subject: { type: 'booking', id: b.code }, facts: { line: own.line } }) : undefined))
  }
  return out
}

/** One run: each part on its own, so trouble in one never keeps back the others */
export async function runNotices(now = new Date()): Promise<string[]> {
  if (!whatsappOn()) return []
  const [rules, hours] = await Promise.all([rulesNow(MESSAGE_RULES), rulesNow(REMINDER_RULES)])
  const minute = now.getUTCHours() * 60 + now.getUTCMinutes()
  const clock: Clock = { now, today: now.toISOString().slice(0, 10), minute, until: hours.pushUntil, rules }
  // With a stand-in Meta (tests, on localhost only) the day's hours are always open, so the check proves the same at any hour
  const daylight = inDaylight(minute, hours) || whatsappSettings().standIn
  const parts = [events, ...(daylight ? [tripReminders, balances, reviews, partnersAhead] : []), mornings]
  const out: string[] = []
  for (const part of parts) {
    try {
      out.push(...(await part(clock)).filter((x): x is string => !!x))
    }
    catch (err) {
      console.error(`[whatsapp] ${part.name}: ${whyOf(err)}`)
    }
  }
  return out
}

/** How long a message may wait to be delivered before its text goes, and whether the others may go now */
export async function coverTimes(now = new Date()): Promise<CoverTimes> {
  const [rules, hours] = await Promise.all([rulesNow(MESSAGE_RULES), rulesNow(REMINDER_RULES)])
  return { urgentMinutes: rules.urgentTextMinutes, laterHours: rules.undeliveredHours, daytime: inDaylight(now.getUTCHours() * 60 + now.getUTCMinutes(), hours) || whatsappSettings().standIn }
}
