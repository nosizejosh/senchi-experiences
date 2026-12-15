import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { booking, bookingLine, bookingPayer, interestSignup, organization, payment, paymentRefund, receipt, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { normalisePhone } from './submitBooking'

/**
 * A guest's own data (#47, #348, D125): find everything we hold for one
 * phone number or email, export it, or forget it. Forgetting anonymises,
 * never deletes: names, phone numbers, emails and the staff note are cleared
 * and the record is marked, so money, partner records and counts still add
 * up (PRD: "deletion keeps the financial records the law requires, without
 * personal details"). Sys-admins only (82Brands is the seller of record).
 * The phone or email asked about is never logged or audited.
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

/** The fields forgetting clears, for the audit entry and the page */
export const FORGOTTEN_FIELDS = ['booking.contact_name (to "Forgotten guest")', 'booking.contact_phone', 'booking.contact_email', 'booking.quote_note', 'booking_payer.name', 'booking_payer.phone', 'booking_payer.email', 'interest_signup.name', 'interest_signup.phone', 'interest_signup.email']

/** Bookings still to come: forgetting them would leave no way to reach the guest about their trip */
const LIVE = ['requested', 'quoted', 'awaiting_payment', 'awaiting_partner', 'confirmed', 'balance_due', 'paid']

async function matches(key: NonNullable<ReturnType<typeof guestKey>>) {
  const db = getAdminDB()
  // As the organiser (the booking's own contact), or as another payer on someone else's booking (#98)
  const organiser = 'phone' in key ? eq(booking.contactPhone, key.phone) : sql`lower(${booking.contactEmail}) = ${key.email}`
  const asPayer = 'phone' in key
    ? sql`exists (select 1 from booking_payer p where p.booking_id = ${booking.id} and p.phone = ${key.phone})`
    : sql`exists (select 1 from booking_payer p where p.booking_id = ${booking.id} and lower(p.email) = ${key.email})`
  const contact = or(organiser, asPayer)
  const bookings = await db.select({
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
    createdVia: booking.createdVia,
    createdAt: booking.createdAt,
    totalPesewas: booking.totalPesewas,
    organiser: sql<boolean>`coalesce(${organiser}, false)`
  }).from(booking).innerJoin(organization, eq(organization.id, booking.organizationId))
    .where(and(contact, isNull(booking.forgottenAt))).orderBy(booking.createdAt).limit(200)
  const signups = await db.select({
    id: interestSignup.id,
    theme: theme.slug,
    name: interestSignup.name,
    phone: interestSignup.phone,
    email: interestSignup.email,
    consentAt: interestSignup.consentAt,
    consentOffers: interestSignup.consentOffers,
    source: interestSignup.source,
    createdAt: interestSignup.createdAt
  }).from(interestSignup).innerJoin(theme, eq(theme.id, interestSignup.themeId))
    .where(and('phone' in key ? eq(interestSignup.phone, key.phone) : sql`lower(${interestSignup.email}) = ${key.email}`, isNull(interestSignup.forgottenAt)))
    .orderBy(interestSignup.createdAt).limit(200)
  const today = new Date().toISOString().slice(0, 10)
  return { key, bookings: bookings.map(b => ({ ...b, organiser: Boolean(b.organiser), live: LIVE.includes(b.status) && b.date >= today })), signups }
}

/** What we hold for this phone or email: bookings (as organiser or payer) and interest sign-ups with their consent */
export async function findGuest(q: string) {
  const key = guestKey(q)
  if (!key) throw new GuestDataError(400, 'Give a phone number or an email address')
  const m = await matches(key)
  return { bookings: m.bookings.map(({ id: _id, ...b }) => b), signups: m.signups.map(({ id: _id, ...s }) => s), fields: FORGOTTEN_FIELDS }
}

/**
 * Everything we hold for this phone or email, for the guest's copy: each
 * booking with its stops, payers, payments, refunds and receipts, and each
 * interest sign-up with its consent. Audited with the booking codes only.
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
        db.select({ bookingId: bookingPayer.bookingId, number: bookingPayer.number, organiser: bookingPayer.isOrganiser, name: bookingPayer.name, phone: bookingPayer.phone, email: bookingPayer.email }).from(bookingPayer).where(inArray(bookingPayer.bookingId, ids)),
        db.select({ bookingId: payment.bookingId, reference: payment.reference, purpose: payment.purpose, amountPesewas: payment.amountPesewas, status: payment.status, channel: payment.channel, paidAt: payment.paidAt }).from(payment).where(inArray(payment.bookingId, ids)),
        db.select({ bookingId: paymentRefund.bookingId, amountPesewas: paymentRefund.amountPesewas, reason: paymentRefund.reason, status: paymentRefund.status, at: paymentRefund.updatedAt }).from(paymentRefund).where(inArray(paymentRefund.bookingId, ids)),
        db.select({ bookingId: receipt.bookingId, kind: receipt.kind, channel: receipt.channel, status: receipt.status, sentAt: receipt.sentAt }).from(receipt).where(inArray(receipt.bookingId, ids))
      ])
    : [[], [], [], [], []]
  const of = <T extends { bookingId: string }>(rows: T[], id: string) => rows.filter(r => r.bookingId === id).map(({ bookingId: _b, ...r }) => r)
  const out = {
    exportedAt: new Date().toISOString(),
    about: 'Everything Senchi Experiences (sold by 82Brands) holds for this phone number or email. Paystack keeps its own record of each payment; ask Paystack for it. Partners kept a booking\'s name, number of guests and contact number for at most 30 days.',
    bookings: m.bookings.map(({ id, live: _live, ...b }) => ({
      ...b,
      stops: of(lines, id),
      payers: of(payers, id),
      payments: of(payments, id),
      refunds: of(refunds, id),
      receipts: of(receipts, id)
    })),
    interestSignups: m.signups.map(({ id: _id, ...s }) => s)
  }
  await logAuditEvent({ userId: by, category: 'guest_data', action: 'guest.exported', targetType: 'guest', targetId: m.bookings.map(b => b.code).join(',').slice(0, 200) || 'signups only', details: JSON.stringify({ bookings: m.bookings.map(b => b.code), signups: m.signups.length }) })
  return out
}

/**
 * Forgets a guest: anonymises every booking and sign-up with this phone or
 * email (#348). Refused while a booking is still to come (they can be
 * forgotten after the trip, or once it is cancelled), and when what matches
 * isn't what the person was shown. One transaction; audited with the booking
 * codes and the fields cleared, never the contact.
 */
export async function forgetGuest(q: string, expect: { bookings: number, signups: number }, by: string) {
  const key = guestKey(q)
  if (!key) throw new GuestDataError(400, 'Give a phone number or an email address')
  const m = await matches(key)
  const live = m.bookings.filter(b => b.live)
  if (live.length) throw new GuestDataError(409, 'A booking is still to come: forget the guest after the trip, or once it is cancelled.', { live: live.map(b => b.code) })
  if (m.bookings.length !== expect.bookings || m.signups.length !== expect.signups) throw new GuestDataError(409, 'What matches changed since you looked. Search again before forgetting.')
  if (!m.bookings.length && !m.signups.length) throw new GuestDataError(404, 'Nothing matches that phone number or email.')
  // Their own bookings are anonymised whole; on someone else's booking only their payer row is cleared
  const own = m.bookings.filter(b => b.organiser).map(b => b.id)
  const others = m.bookings.filter(b => !b.organiser).map(b => b.id)
  const now = new Date()
  await getAdminDB().transaction(async (tx) => {
    if (own.length) {
      await tx.update(booking).set({ contactName: 'Forgotten guest', contactPhone: null, contactEmail: null, quoteNote: null, forgottenAt: now }).where(inArray(booking.id, own))
      await tx.update(bookingPayer).set({ name: null, phone: null, email: null }).where(inArray(bookingPayer.bookingId, own))
    }
    if (others.length) {
      const theirs = 'phone' in m.key ? eq(bookingPayer.phone, m.key.phone) : sql`lower(${bookingPayer.email}) = ${m.key.email}`
      await tx.update(bookingPayer).set({ name: null, phone: null, email: null }).where(and(inArray(bookingPayer.bookingId, others), theirs))
    }
    if (m.signups.length) {
      await tx.update(interestSignup).set({ name: null, phone: null, email: null, forgottenAt: now }).where(inArray(interestSignup.id, m.signups.map(s => s.id)))
    }
  })
  await logAuditEvent({ userId: by, category: 'guest_data', action: 'guest.forgotten', targetType: 'guest', targetId: m.bookings.map(b => b.code).join(',').slice(0, 200) || 'signups only', details: JSON.stringify({ bookings: m.bookings.filter(b => b.organiser).map(b => b.code), asPayer: m.bookings.filter(b => !b.organiser).map(b => b.code), signups: m.signups.length, fields: FORGOTTEN_FIELDS }) })
  return { bookings: m.bookings.map(b => b.code), signups: m.signups.length }
}
