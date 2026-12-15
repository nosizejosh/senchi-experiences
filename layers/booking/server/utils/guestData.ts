import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { auditLog, booking, bookingLine, bookingPayer, interestSignup, organization, payment, paymentRefund, receipt, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { normalisePhone } from '../../../themes/shared/utils/contact'
import { GUEST_RETENTION_MONTHS, oldEnough, retentionCutoff } from '../../shared/utils/retention'

/**
 * A guest's own data (#47, #348, D125): find everything we hold for one
 * phone number or email, export it, or forget it. Forgetting anonymises,
 * never deletes: names, phone numbers, emails and the staff note are cleared
 * and the record is marked, so money, partner records and counts still add
 * up (PRD: "deletion keeps the financial records the law requires, without
 * personal details"). Sys-admins only (82Brands is the seller of record).
 * The phone or email asked about is never logged or audited. On someone
 * else's booking (they paid a share) the person gets only their own payer
 * row and payments, never the organiser's or other payers' details.
 */

export class GuestDataError extends Error {
  constructor(public statusCode: number, message: string, public data?: Record<string, unknown>) { super(message) }
}

/** A phone number (as +233… or +<country>…) or an email (lower case); null when it is neither */
export function guestKey(q: string): { phone: string } | { email: string } | null {
  const t = q.trim()
  if (t.includes('@')) return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t) && t.length <= 254 ? { email: t.toLowerCase() } : null
  const phone = normalisePhone(t)
  return phone ? { phone } : null
}

/** A booking or sign-up from before wording versions were kept (#439, D133) */
const NOT_RECORDED = 'not recorded (made before wording versions were kept, #439)'

/** The fields forgetting clears, for the audit entry and the page */
export const FORGOTTEN_FIELDS = ['booking.contact_name (to "Forgotten guest")', 'booking.contact_phone', 'booking.contact_email', 'booking.quote_note', 'booking.request_hash (made from the contact)', 'booking_payer.name, phone and email (theirs only)', 'interest_signup.name', 'interest_signup.phone', 'interest_signup.email']

/** Open statuses: with a trip day still to come, forgetting would leave no way to reach the guest about it */
const LIVE = ['requested', 'quoted', 'awaiting_payment', 'awaiting_partner', 'confirmed', 'balance_due', 'paid']
const MAX = 200

type Key = NonNullable<ReturnType<typeof guestKey>>

async function matches(key: Key) {
  const db = getAdminDB()
  // As the organiser (the booking's own contact), or as another payer on someone else's booking (#98)
  const organiser = 'phone' in key ? eq(booking.contactPhone, key.phone) : sql`lower(${booking.contactEmail}) = ${key.email}`
  const payerIs = 'phone' in key ? sql`p.phone = ${key.phone}` : sql`lower(p.email) = ${key.email}`
  const asPayer = sql`exists (select 1 from booking_payer p where p.booking_id = ${booking.id} and ${payerIs})`
  const today = new Date().toISOString().slice(0, 10)
  const rows = await db.select({
    id: booking.id,
    code: booking.code,
    host: organization.name,
    theme: booking.themeSlug,
    date: booking.onDate,
    nights: booking.nights,
    guests: booking.guests,
    status: booking.status,
    contactName: booking.contactName,
    contactPhone: booking.contactPhone,
    contactEmail: booking.contactEmail,
    termsAcceptedAt: booking.termsAcceptedAt,
    termsVersion: booking.termsVersion,
    createdVia: booking.createdVia,
    createdAt: booking.createdAt,
    totalPesewas: booking.totalPesewas,
    organiser: sql<boolean>`coalesce(${organiser}, false)`,
    // The last day anything happens: the trip day plus its nights, or a later stop
    lastDay: sql<string>`greatest(${booking.onDate} + coalesce(${booking.nights}, 0), (select max(l.on_date) from booking_line l where l.booking_id = ${booking.id}))::text`,
    refundPending: sql<boolean>`exists (select 1 from payment_refund r where r.booking_id = ${booking.id} and r.status = 'pending')`,
    payerIds: sql<string[]>`array(select p.id::text from booking_payer p where p.booking_id = ${booking.id} and ${payerIs})`
  }).from(booking).innerJoin(organization, eq(organization.id, booking.organizationId))
    .where(and(or(organiser, asPayer), isNull(booking.forgottenAt))).orderBy(booking.createdAt).limit(MAX + 1)
  const signups = await db.select({
    id: interestSignup.id,
    theme: theme.slug,
    name: interestSignup.name,
    phone: interestSignup.phone,
    email: interestSignup.email,
    consentAt: interestSignup.consentAt,
    consentOffers: interestSignup.consentOffers,
    consentWording: interestSignup.consentWording,
    consentVersion: interestSignup.consentVersion,
    source: interestSignup.source,
    createdAt: interestSignup.createdAt
  }).from(interestSignup).innerJoin(theme, eq(theme.id, interestSignup.themeId))
    .where(and('phone' in key ? eq(interestSignup.phone, key.phone) : sql`lower(${interestSignup.email}) = ${key.email}`, isNull(interestSignup.forgottenAt)))
    .orderBy(interestSignup.createdAt).limit(MAX + 1)
  if (rows.length > MAX || signups.length > MAX) throw new GuestDataError(409, `More than ${MAX} bookings or sign-ups carry this: ask the Site chat to handle it.`)
  const bookings = rows.map((b) => {
    const isOrganiser = Boolean(b.organiser)
    // Someone else's booking: the organiser's details and the terms they agreed are not this person's
    const contact = isOrganiser
      ? { contactName: b.contactName, contactPhone: b.contactPhone, contactEmail: b.contactEmail, termsAcceptedAt: b.termsAcceptedAt, termsVersion: b.termsVersion }
      : { contactName: null, contactPhone: null, contactEmail: null, termsAcceptedAt: null, termsVersion: null }
    return { ...b, ...contact, organiser: isOrganiser, payerIds: b.payerIds ?? [], live: (LIVE.includes(b.status) && b.lastDay >= today) || Boolean(b.refundPending) }
  })
  // The other phone numbers and emails on their own bookings and sign-ups: they may need forgetting too
  const mine = 'phone' in key ? key.phone : key.email
  const alsoUsed = [...new Set([
    ...bookings.filter(b => b.organiser).flatMap(b => [b.contactPhone, b.contactEmail?.toLowerCase()]),
    ...signups.flatMap(s => [s.phone, s.email?.toLowerCase()])
  ].filter((x): x is string => !!x && x !== mine))]
  return { key, bookings, signups, alsoUsed }
}

/** What we hold for this phone or email: bookings (as organiser or payer), interest sign-ups with their consent, and other contacts they used */
export async function findGuest(q: string) {
  const key = guestKey(q)
  if (!key) throw new GuestDataError(400, 'Give a phone number or an email address')
  const m = await matches(key)
  return {
    bookings: m.bookings.map(({ id: _id, payerIds: _p, refundPending: _r, lastDay: _l, ...b }) => b),
    signups: m.signups.map(({ id: _id, ...s }) => s),
    alsoUsed: m.alsoUsed,
    fields: FORGOTTEN_FIELDS
  }
}

/**
 * Everything we hold for this phone or email, for the guest's copy: each of
 * their own bookings with its stops, payers, payments, refunds and receipts;
 * on someone else's booking only their own payer row, payments and refunds;
 * and each interest sign-up with its consent. Audited with the codes only.
 */
export async function exportGuest(q: string, by: string) {
  const key = guestKey(q)
  if (!key) throw new GuestDataError(400, 'Give a phone number or an email address')
  const m = await matches(key)
  const db = getAdminDB()
  const ids = m.bookings.map(b => b.id)
  const [lines, payers, payments, refunds, receipts] = ids.length
    ? await Promise.all([
        db.select({ bookingId: bookingLine.bookingId, label: bookingLine.label, date: bookingLine.onDate, units: bookingLine.units, unitLabel: bookingLine.unitLabel, amountPesewas: bookingLine.amountPesewas, status: bookingLine.status }).from(bookingLine).where(inArray(bookingLine.bookingId, ids)).orderBy(bookingLine.sortOrder),
        db.select({ id: bookingPayer.id, bookingId: bookingPayer.bookingId, number: bookingPayer.number, organiser: bookingPayer.isOrganiser, name: bookingPayer.name, phone: bookingPayer.phone, email: bookingPayer.email }).from(bookingPayer).where(inArray(bookingPayer.bookingId, ids)),
        db.select({ id: payment.id, bookingId: payment.bookingId, payerId: payment.payerId, reference: payment.reference, purpose: payment.purpose, amountPesewas: payment.amountPesewas, status: payment.status, channel: payment.channel, paidAt: payment.paidAt }).from(payment).where(inArray(payment.bookingId, ids)),
        db.select({ bookingId: paymentRefund.bookingId, paymentId: paymentRefund.paymentId, amountPesewas: paymentRefund.amountPesewas, reason: paymentRefund.reason, status: paymentRefund.status, at: paymentRefund.processedAt }).from(paymentRefund).where(inArray(paymentRefund.bookingId, ids)),
        db.select({ bookingId: receipt.bookingId, kind: receipt.kind, channel: receipt.channel, status: receipt.status, sentAt: receipt.sentAt }).from(receipt).where(inArray(receipt.bookingId, ids))
      ])
    : [[], [], [], [], []]
  const out = {
    exportedAt: new Date().toISOString(),
    about: 'Everything Senchi Experiences (sold by 82Brands) holds for this phone number or email. Paystack keeps its own record of each payment; ask Paystack for it. Partners kept a booking\'s name, number of guests and contact number for at most 30 days.',
    bookings: m.bookings.map((b) => {
      // Their own booking: all of it. Someone else's: only their payer row and the payments and refunds of it
      const mine = (payerId: string) => b.organiser || b.payerIds.includes(payerId)
      const pays = payments.filter(p => p.bookingId === b.id && mine(p.payerId))
      const payIds = new Set(pays.map(p => p.id))
      return {
        code: b.code,
        host: b.host,
        occasion: b.theme,
        date: b.date,
        nights: b.nights,
        guests: b.guests,
        status: b.status,
        madeAt: b.createdAt,
        role: b.organiser ? 'organiser' : 'a payer on someone else\'s booking',
        ...(b.organiser ? { contactName: b.contactName, contactPhone: b.contactPhone, contactEmail: b.contactEmail, termsAgreedAt: b.termsAcceptedAt, termsVersion: b.termsAcceptedAt ? (b.termsVersion ?? NOT_RECORDED) : null } : {}),
        stops: lines.filter(l => l.bookingId === b.id).map(({ bookingId: _b, ...l }) => l),
        payers: payers.filter(p => p.bookingId === b.id && mine(p.id)).map(({ id: _i, bookingId: _b, ...p }) => p),
        payments: pays.map(({ id: _i, bookingId: _b, payerId: _p, ...p }) => p),
        refunds: refunds.filter(r => r.bookingId === b.id && payIds.has(r.paymentId)).map(({ bookingId: _b, paymentId: _p, ...r }) => r),
        receipts: b.organiser ? receipts.filter(r => r.bookingId === b.id).map(({ bookingId: _b, ...r }) => r) : []
      }
    }),
    interestSignups: m.signups.map(({ id: _id, ...s }) => ({ ...s, consentWording: s.consentWording ?? NOT_RECORDED, consentVersion: s.consentVersion ?? NOT_RECORDED }))
  }
  await logAuditEvent({ userId: by, category: 'guest_data', action: 'guest.exported', targetType: 'guest', targetId: m.bookings.map(b => b.code).join(',').slice(0, 200) || 'signups only', details: JSON.stringify({ bookings: m.bookings.map(b => b.code), signups: m.signups.length }) })
  return out
}

/**
 * Forgets a guest: anonymises their bookings, their payer rows and their
 * sign-ups with this phone or email (#348). Refused while a booking is still
 * to come or a refund is on its way, and when what matches isn't what the
 * person was shown. One transaction with its audit entry: the codes and the
 * fields cleared, never the contact.
 */
export async function forgetGuest(q: string, expect: { bookings: number, signups: number }, by: string) {
  const key = guestKey(q)
  if (!key) throw new GuestDataError(400, 'Give a phone number or an email address')
  const m = await matches(key)
  const live = m.bookings.filter(b => b.live)
  if (live.length) throw new GuestDataError(409, 'A booking is still to come or has a refund on its way: forget the guest after the trip, or once it is cancelled and refunded.', { live: live.map(b => b.code) })
  if (m.bookings.length !== expect.bookings || m.signups.length !== expect.signups) throw new GuestDataError(409, 'What matches changed since you looked. Search again before forgetting.')
  if (!m.bookings.length && !m.signups.length) throw new GuestDataError(404, 'Nothing matches that phone number or email.')
  await anonymise(m, { userId: by, reason: 'request' })
  return { bookings: m.bookings.map(b => b.code), signups: m.signups.length, alsoUsed: m.alsoUsed }
}

/**
 * Anonymises what one search found, in one transaction with its audit entry
 * (#348, D125): on request from System → Guests and data, or by the monthly
 * retention job (#433, D134, no user). Never deletes a row.
 */
async function anonymise(m: Awaited<ReturnType<typeof matches>>, by: { userId: string | null, reason: 'request' | 'retention' }) {
  // Their own bookings are anonymised with the organiser's payer row; other people who paid a share keep theirs.
  // On someone else's booking only their own payer row is cleared
  const own = m.bookings.filter(b => b.organiser).map(b => b.id)
  const payerIds = m.bookings.flatMap(b => b.payerIds)
  const now = new Date()
  await getAdminDB().transaction(async (tx) => {
    if (own.length) {
      await tx.update(booking).set({ contactName: 'Forgotten guest', contactPhone: null, contactEmail: null, quoteNote: null, requestHash: 'forgotten', forgottenAt: now }).where(inArray(booking.id, own))
      await tx.update(bookingPayer).set({ name: null, phone: null, email: null, forgottenAt: now }).where(and(inArray(bookingPayer.bookingId, own), eq(bookingPayer.isOrganiser, true)))
    }
    if (payerIds.length) await tx.update(bookingPayer).set({ name: null, phone: null, email: null, forgottenAt: now }).where(inArray(bookingPayer.id, payerIds))
    if (m.signups.length) {
      await tx.update(interestSignup).set({ name: null, phone: null, email: null, forgottenAt: now }).where(inArray(interestSignup.id, m.signups.map(s => s.id)))
    }
    // Audited in the same transaction: no guest is forgotten without its entry
    await tx.insert(auditLog).values({ userId: by.userId, category: 'guest_data', action: 'guest.forgotten', targetType: 'guest', targetId: m.bookings.map(b => b.code).join(',').slice(0, 200) || 'signups only', status: 'success', details: JSON.stringify({ reason: by.reason, bookings: m.bookings.filter(b => b.organiser).map(b => b.code), asPayer: m.bookings.filter(b => !b.organiser).map(b => b.code), signups: m.signups.length, fields: FORGOTTEN_FIELDS }) })
  })
}

export const RETENTION_QUEUE = 'guests.retention'

/**
 * The monthly retention job (#433, D134): forgets every guest whose last
 * trip and last sign-up are more than GUEST_RETENTION_MONTHS ago, the same
 * way a request does (anonymise, never delete), unless they booked or signed
 * up again under that phone number or email, or under another one on their
 * own bookings. Never logs a phone number or email; one audit entry per
 * guest, with no user and the reason "retention". A dry run counts what it
 * would do and changes nothing (System → Guests and data shows it).
 */
export async function retentionSweep(opts: { today?: string, limit?: number, dryRun?: boolean } = {}) {
  const { today = new Date().toISOString().slice(0, 10), limit = 500, dryRun = false } = opts
  const cutoff = retentionCutoff(today)
  const db = getAdminDB()
  // Every phone and email on a booking, a payer row or a sign-up old enough to look at
  const lastDay = sql`greatest(b.on_date + coalesce(b.nights, 0), (select max(l.on_date) from booking_line l where l.booking_id = b.id))`
  const keys = (await db.execute(sql`
    select distinct k from (
      select b.contact_phone as k from booking b where b.forgotten_at is null and ${lastDay} < ${cutoff}::date
      union select lower(b.contact_email) from booking b where b.forgotten_at is null and ${lastDay} < ${cutoff}::date
      union select p.phone from booking_payer p join booking b on b.id = p.booking_id where p.forgotten_at is null and ${lastDay} < ${cutoff}::date
      union select lower(p.email) from booking_payer p join booking b on b.id = p.booking_id where p.forgotten_at is null and ${lastDay} < ${cutoff}::date
      union select s.phone from interest_signup s where s.forgotten_at is null and s.consent_at < ${cutoff}::date
      union select lower(s.email) from interest_signup s where s.forgotten_at is null and s.consent_at < ${cutoff}::date
    ) keys where k is not null limit ${limit}`)).rows.map(r => String((r as { k: string }).k))
  const out = { cutoff, dryRun, months: GUEST_RETENTION_MONTHS, looked: 0, forgotten: 0, bookings: 0, signups: 0, keptBookedAgain: 0, keptLive: 0, keptTooMany: 0 }
  const activity = (m: Awaited<ReturnType<typeof matches>>) => ({
    lastDays: m.bookings.map(b => b.lastDay),
    signupDays: m.signups.map(s => new Date(s.consentAt).toISOString().slice(0, 10)),
    live: m.bookings.some(b => b.live)
  })
  // One guest often has a phone and an email: count them once, in a dry run too
  const seen = new Set<string>()
  for (const k of keys) {
    const key = guestKey(k)
    if (!key) continue
    out.looked++
    try {
      const m = await matches(key)
      if (!m.bookings.length && !m.signups.length) continue
      const ids = [...m.bookings.map(b => `b:${b.id}`), ...m.signups.map(x => `s:${x.id}`)]
      if (ids.every(id => seen.has(id))) continue
      // Their other numbers and emails: booking again under any of them keeps this one too
      const others = await Promise.all(m.alsoUsed.map(a => guestKey(a)).filter((x): x is Key => !!x).map(x => matches(x)))
      const all = [m, ...others].map(activity)
      const merged = { lastDays: all.flatMap(a => a.lastDays), signupDays: all.flatMap(a => a.signupDays), live: all.some(a => a.live) }
      ids.forEach(id => seen.add(id))
      if (merged.live) { out.keptLive++; continue }
      if (!oldEnough(merged, cutoff)) { out.keptBookedAgain++; continue }
      if (!dryRun) await anonymise(m, { userId: null, reason: 'retention' })
      out.forgotten++
      out.bookings += m.bookings.length
      out.signups += m.signups.length
    }
    catch (err) {
      if (err instanceof GuestDataError && err.statusCode === 409) { out.keptTooMany++; continue }
      throw err
    }
  }
  return out
}
