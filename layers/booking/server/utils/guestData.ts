import { forgetGates, gatesOfBookings } from '../../../gates/server/utils/guestGate'
import { WISHES_START } from '../../shared/utils/notes'
import { and, eq, inArray, isNotNull, isNull, like, or, sql, type SQL } from 'drizzle-orm'
import { booking, bookingLine, bookingNote, bookingPayer, groupAsk, groupComment, groupMember, groupPlan, groupTraveller, interestSignup, memoryMember, organization, payment, paymentRefund, product, pushSubscription, receipt, stayOrder, stayOrderItem, stayTap, theme, tripRating, type MemberFlights } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { forgetCardWords, forgetWords, trace } from '../../../activity/server/utils/trace'
import { normalisePhone } from '../../../themes/shared/utils/contact'
import { eraAt, type RuleEra } from '../../../shared/shared/utils/ruleSettings'
import { memoryKeptUntil, oldEnough, retentionCutoff } from '../../shared/utils/retention'
import { comeBacksHeld } from '../../../messaging/server/utils/comeBackDue'
import { forgetWhatsApp, whatsAppHeld } from '../../../messaging/server/utils/whatsappForget'
import { periodsOfVersion, type RetentionRules } from '../../shared/utils/retentionRules'
import { retentionEras } from './retentionPeriods'
import { FORGET_WORDS, ratingsOfBookings } from './ratings'
import { forgetReplies, repliesSentTo } from './reviewReplyForget'
import { albumItemsAdded, forgetAlbumPeople, honourItemsAdded } from '../../../memories/server/utils/memoryForget'
import { groupPhone, phoneKey, wishesWithout } from '../../../groups/server/utils/groupData'
import { NAME_GONE } from '../../../groups/server/utils/groupAsks'
import { endSurpriseInAlbum } from '../../../memories/server/utils/memoryHonour'
import { reportWaitingOn } from '../../../around/server/utils/aroundChat'
import { aroundOfBookings, forgetAround } from '../../../around/server/utils/aroundForget'
import { dropHuntPlayers, huntsOfMembers } from '../../../trails/server/utils/huntPeople'
import { agreementsHeld } from '../../../field/server/utils/agreementOffice'
import { forgetGuideWaits, guideWaitsOf } from '../../../field/server/utils/guide'
import { prospectsHeld } from '../../../field/server/utils/scoutOffice'
import { forgetSpotters, tipsHeld } from '../../../field/server/utils/tips'
import { forgetIncidentWords, incidentsAreTheirs, incidentsOfBookings, lockIncidentsOf } from '../../../tripdays/server/utils/incidentGuestData'
import { siteBrand } from '../../../themes/shared/utils/siteBrand'

import type { BookedPlace } from '../../../catalogue/shared/utils/ridePrice'

/**
 * A guest's own data (#47, #348, D125): find everything we hold for one
 * phone number or email, export it, or forget it. Forgetting anonymises,
 * never deletes: names, phone numbers, emails and the staff note are cleared
 * and the record is marked, so money, partner records and counts still add
 * up (PRD: "deletion keeps the financial records the law requires, without
 * personal details"). Sys-admins only (82Brands is the seller of record).
 * The phone or email asked about is never logged or audited. On someone
 * else's booking (they paid a share) the person gets only their own payer
 * row and payments, never the organiser's or other payers' details. Shared
 * trip plans (#515, D231) are found by phone (a member gives no email): the
 * person's membership, their comments and their own place on the list,
 * never the plan's link code or other members.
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

/** Where a ride priced by the trip went (#1121, D531): the places go, from its label too; how far it was and what it cost stay */
const NO_PLACE: BookedPlace = { name: 'Forgotten', lat: null, lng: null, region: null, town: null }
const forgetTrips = (tx: Pick<ReturnType<typeof getAdminDB>, 'update'>, own: string[]) => tx.update(bookingLine).set({
  trip: sql`${bookingLine.trip} || ${JSON.stringify({ from: NO_PLACE, to: NO_PLACE })}::jsonb`,
  label: sql`coalesce((select ${product.name} from ${product} where ${product.id} = ${bookingLine.productId}), 'A ride')`
}).where(and(inArray(bookingLine.bookingId, own), isNotNull(bookingLine.trip)))

/** A booking or sign-up from before wording versions were kept (#439, D133) */
const NOT_RECORDED = 'not recorded (made before wording versions were kept, #439)'

/** The fields the monthly retention job lists in its audit entry (D134), as before #515: shared trip plans forget themselves System's days after the trip (D160, #664) */
export const RETENTION_FIELDS = ['booking.contact_name (to "Forgotten guest")', 'booking.contact_phone', 'booking.contact_email', 'booking.quote_note', 'booking.request_hash (made from the contact)', 'booking.offers_agreed (what they said about offers as they booked), its day and its words (#1331)', 'booking_line.arrival\'s flight number (an airport pick-up\'s, #540)', 'booking_line.trip\'s two places, and their names in its label (a ride priced by the trip, #1121; the kilometres and the price stay)', 'gate (where their car fetches them, with its words and photo, #1307)', 'stay_order.note (what they wrote on orders in their flat, #66)', 'booking_note.body (what they asked their host for in the planner, #865)', 'trip_rating.words (what they said about each stop, off its page too; the stars stay, #742)', 'review_reply.message (what we wrote back to them, and in its approval, #1098)', 'around_person.first_name and what they were up for, with their tables, asks and chats (#935, #982)', 'booking_payer.name, phone and email (theirs only)', 'interest_signup.name', 'interest_signup.phone', 'interest_signup.email', 'guide_wait.phone and email (a place on the guide they asked to be told of, #1128)', 'push_subscription.endpoint and keys (ended)', 'gift_card.send_to, recipient_name, from_name and note (the card keeps working)']
/** The fields forgetting on request clears, for the audit entry and the page */
export const FORGOTTEN_FIELDS = [...RETENTION_FIELDS, 'group_member.first_name (to "Guest"), phone, link key and flights (shared trip plans, #515, #644)', 'group_comment.body (their comments, emptied)', 'group_traveller.first_name (to "Guest") and note (their own place on the list; the stops they skip stay, so the plan\'s prices don\'t change)', 'group_ask (their requests to join shared plans, deleted; a no before the trip keeps only the number\'s keyed hash, #1130)', 'group_plan.wishes (the ones they wrote for the host on a shared plan, #868)', 'the photos and clips they added to their trips\' albums (destroyed with both stored copies, #589), with their album member, hearts, album keys and anniversary push address', 'tip_spotter.contact, credit_name and payee (places they told us of; the tips stay, and a reward not given yet lapses, #1110)', 'group_plan.surprise (the first name, teaser, what to wear and clues the organisers wrote for them), surprise_code and surprise_phone_key, when the plan was a surprise for them (#604): their link stops, as when organisers turn the surprise off']

/** What a booking kept of the box for offers (#1331): an answer with nobody's number beside it says nothing */
const FORGET_OFFERS = { offersAgreed: null, offersAt: null, offersWording: null, offersVersion: null }

/** With Trip days' setting on, forgetting also clears these in the same go (#1292, D519) */
export const INCIDENT_FIELDS = 'trip_incident_event.words, trip_incident.outcome and its message (what our team typed about anything that went wrong on their trips, #1292)'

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
    offersAgreed: booking.offersAgreed,
    offersAt: booking.offersAt,
    offersWording: booking.offersWording,
    offersVersion: booking.offersVersion,
    createdVia: booking.createdVia,
    createdAt: booking.createdAt,
    totalPesewas: booking.totalPesewas,
    organiser: sql<boolean>`coalesce(${organiser}, false)`,
    // The last day anything happens: the trip day plus its nights, or a later stop
    lastDay: sql<string>`greatest(${booking.onDate} + coalesce(${booking.nights}, 0), (select max(l.on_date) from booking_line l where l.booking_id = ${booking.id}))::text`,
    refundPending: sql<boolean>`exists (select 1 from payment_refund r where r.booking_id = ${booking.id} and r.status in ('pending', 'failed'))`,
    payerIds: sql<string[]>`array(select p.id::text from booking_payer p where p.booking_id = ${booking.id} and ${payerIs})`
  }).from(booking).innerJoin(organization, eq(organization.id, booking.organizationId))
    .where(and(or(organiser, asPayer), isNull(booking.forgottenAt))).orderBy(booking.createdAt).limit(MAX + 1)
  const occasions = await db.select({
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
  // Places on the guide they asked to be told of (#1128, D516): a sign-up like an occasion's, and forgotten as one
  const places = (await guideWaitsOf(key, MAX + 1)).map(({ title, ...w }) => ({ ...w, theme: `The guide: ${title}`, name: null, consentOffers: false, source: 'guide' }))
  const signups = [...occasions, ...places]
  // Shared trip plans they joined (#515, D231): members give a phone only. Never the plan's link code
  const plans = 'phone' in key
    ? (await db.execute(sql`
        select m.id, gp.theme_slug as theme, gp.on_date::text as date, gp.ends_on::text as "endsOn", m.first_name as "firstName", m.role, m.created_at as "joinedAt", m.flights, m.share_phone as "sharePhone",
          (select coalesce(jsonb_agg(w->>'text'), '[]'::jsonb) from jsonb_array_elements(coalesce(gp.wishes, '[]'::jsonb)) w where w->>'by' = m.id::text) as wishes,
          (select count(*)::int from group_comment c where c.member_id = m.id and c.deleted_at is null) as comments
        from group_member m join group_plan gp on gp.id = m.group_id
        where m.phone = ${key.phone} and gp.forgotten_at is null
        order by m.created_at limit ${MAX + 1}`)).rows as Array<{ id: string, theme: string, date: string, endsOn: string, firstName: string, role: string, joinedAt: string, flights: MemberFlights | null, sharePhone: boolean, wishes: string[], comments: number }>
    : []
  // Surprises for them (#604, D266): the organisers gave their number, kept only as a keyed hash (D180). Never the codes or the friends
  const surprises = 'phone' in key
    ? (await db.execute(sql`
        select gp.id, gp.theme_slug as theme, gp.on_date::text as date, gp.ends_on::text as "endsOn", gp.surprise->>'forName' as "firstName",
          gp.surprise->>'tease' as tease, gp.surprise->>'wear' as wear, coalesce(gp.surprise->'clues', '{}'::jsonb) as clues
        from group_plan gp
        where gp.surprise_phone_key = ${phoneKey(groupPhone(key.phone) ?? key.phone)} and gp.forgotten_at is null
        order by gp.on_date limit ${MAX + 1}`)).rows as Array<{ id: string, theme: string, date: string, endsOn: string, firstName: string, tease: string, wear: string | null, clues: Record<string, string> }>
    : []
  // Shared plans they asked to join, or were kept out of (#1130, #1065): found by the number's keyed hash, which outlasts the number
  const asks = 'phone' in key
    ? (await db.execute(sql`
        select a.id, gp.theme_slug as theme, gp.on_date::text as date, gp.ends_on::text as "endsOn", a.first_name as "firstName", a.note, a.state, a.phone is not null as "numberHeld", a.created_at as "askedAt"
        from group_ask a join group_plan gp on gp.id = a.group_id
        where a.phone_key = ${phoneKey(groupPhone(key.phone) ?? key.phone)} and gp.forgotten_at is null
        order by a.created_at limit ${MAX + 1}`)).rows as Array<{ id: string, theme: string, date: string, endsOn: string, firstName: string, note: string | null, state: string, numberHeld: boolean, askedAt: string }>
    : []
  if (asks.length > MAX || rows.length > MAX || signups.length > MAX || plans.length > MAX || surprises.length > MAX) throw new GuestDataError(409, `More than ${MAX} bookings, sign-ups or shared plans carry this: ask the Site chat to handle it.`)
  const bookings = rows.map((b) => {
    const isOrganiser = Boolean(b.organiser)
    // Someone else's booking: the organiser's details and the terms they agreed are not this person's
    const contact = isOrganiser
      ? { contactName: b.contactName, contactPhone: b.contactPhone, contactEmail: b.contactEmail, termsAcceptedAt: b.termsAcceptedAt, termsVersion: b.termsVersion }
      : { contactName: null, contactPhone: null, contactEmail: null, termsAcceptedAt: null, termsVersion: null, offersAgreed: null, offersAt: null, offersWording: null, offersVersion: null }
    return { ...b, ...contact, organiser: isOrganiser, payerIds: b.payerIds ?? [], live: (LIVE.includes(b.status) && b.lastDay >= today) || Boolean(b.refundPending) }
  })
  // The other phone numbers and emails on their own bookings and sign-ups: they may need forgetting too
  const mine = 'phone' in key ? key.phone : key.email
  const alsoUsed = [...new Set([
    ...bookings.filter(b => b.organiser).flatMap(b => [b.contactPhone, b.contactEmail?.toLowerCase()]),
    ...signups.flatMap(s => [s.phone, s.email?.toLowerCase()])
  ].filter((x): x is string => !!x && x !== mine))]
  // What they added to each trip's album (#589, D259), counted: forgetting destroys it
  const [added, honourAdded] = await Promise.all([albumItemsAdded(plans.map(p => p.id)), honourItemsAdded(surprises.map(p => p.id))])
  // A plan whose trip is still to come: forgetting would drop them from it, so they leave it themselves (Leave this plan).
  // A surprise still to come: forgetting would let their number join the plan and spoil it, so it waits for the trip (D266)
  return {
    key, bookings, signups, alsoUsed, asks,
    plans: plans.map(p => ({ ...p, albumItems: added.get(p.id) ?? 0, live: p.endsOn >= today })),
    surprises: surprises.map(p => ({ ...p, albumItems: honourAdded.get(p.id) ?? 0, live: p.endsOn >= today }))
  }
}

/** What we hold for this phone or email: bookings (as organiser or payer), interest sign-ups with their consent, shared trip plans they joined, and other contacts they used */
export async function findGuest(q: string) {
  const key = guestKey(q)
  if (!key) throw new GuestDataError(400, 'Give a phone number or an email address')
  const m = await matches(key)
  // Counted only when forgetting would clear them (#1292)
  const clears = await incidentsAreTheirs()
  const incidents = clears ? (await incidentsOfBookings(m.bookings.filter(b => b.organiser).map(b => b.id))).length : 0
  return {
    bookings: m.bookings.map(({ id: _id, payerIds: _p, refundPending: _r, lastDay: _l, ...b }) => b),
    signups: m.signups.map(({ id: _id, ...s }) => s),
    plans: m.plans.map(({ id: _id, endsOn: _e, wishes: _w, sharePhone: _s, flights, ...p }) => ({ ...p, flights: flights ? Object.keys(flights).length : 0 })),
    surprises: m.surprises.map(({ id: _id, endsOn: _e, tease: _t, wear: _w, clues: _c, ...p }) => p),
    // A business a scout wrote down with this number (#1139): cleared in System → Scouts, not here
    prospects: 'phone' in key ? (await prospectsHeld(key.phone)).map(p => ({ name: p.name, foundAt: p.foundAt, keptUntil: p.keptUntil })) : [],
    // Places they told us of (#1110): their number as a spotter goes when they are forgotten
    tips: 'phone' in key ? (await tipsHeld(key.phone))?.tips.length ?? 0 : 0,
    asks: m.asks.map(a => ({ theme: a.theme, date: a.date, firstName: a.firstName, waiting: a.state === 'waiting' })),
    alsoUsed: m.alsoUsed,
    incidents,
    fields: clears ? [...FORGOTTEN_FIELDS, INCIDENT_FIELDS] : FORGOTTEN_FIELDS
  }
}

/**
 * Group trips' albums this number opened (#133, D208): the trip, the day,
 * how many items they added, until when it is kept and on how many phones
 * the anniversary note is waiting. Never a photo: the
 * guest saves those themselves with Save everything. Found by the phone
 * while the group keeps it (D160: System's days after the trip).
 */
async function albumsOf(key: Key) {
  if (!('phone' in key)) return []
  const rows = await getAdminDB().select({
    trip: sql<string>`coalesce(${groupPlan.plan}->>'name', ${groupPlan.themeSlug})`,
    date: groupPlan.onDate,
    endsOn: groupPlan.endsOn,
    madeAt: groupPlan.createdAt,
    added: sql<number>`(select count(*)::int from memory_item i where i.member_id = ${memoryMember.id})`,
    phones: sql<number>`(select count(*)::int from memory_reminder r where r.member_id = ${memoryMember.id} and r.sent_at is null)`
  }).from(memoryMember)
    .innerJoin(groupMember, eq(groupMember.id, memoryMember.groupMemberId))
    .innerJoin(groupPlan, eq(groupPlan.id, memoryMember.groupId))
    .where(eq(groupMember.phone, key.phone))
  const eras = await retentionEras()
  return rows.map(r => ({ trip: r.trip, date: r.date, itemsAdded: r.added, keptUntil: memoryKeptUntil(r.endsOn, eraAt(eras, r.madeAt).albumMonths), anniversaryNoteOnPhones: r.phones, photos: 'Not included: open the album and use Save all' }))
}

/**
 * Everything we hold for this phone or email, for the guest's copy: each of
 * their own bookings with its stops, payers, payments, refunds and receipts;
 * on someone else's booking only their own payer row, payments and refunds;
 * each interest sign-up with its consent; and each shared trip plan they
 * joined (#515): their first name and role, their comments and their own
 * place on the list. Audited with the codes only.
 */
export async function exportGuest(q: string, by: string) {
  const key = guestKey(q)
  if (!key) throw new GuestDataError(400, 'Give a phone number or an email address')
  const m = await matches(key)
  const db = getAdminDB()
  const ids = m.bookings.map(b => b.id)
  const [lines, payers, payments, refunds, receipts, flatOrders, inOut, wishes] = ids.length
    ? await Promise.all([
        db.select({ bookingId: bookingLine.bookingId, label: bookingLine.label, date: bookingLine.onDate, units: bookingLine.units, unitLabel: bookingLine.unitLabel, amountPesewas: bookingLine.amountPesewas, status: bookingLine.status, arrival: bookingLine.arrival, trip: bookingLine.trip }).from(bookingLine).where(inArray(bookingLine.bookingId, ids)).orderBy(bookingLine.sortOrder),
        db.select({ id: bookingPayer.id, bookingId: bookingPayer.bookingId, number: bookingPayer.number, organiser: bookingPayer.isOrganiser, name: bookingPayer.name, phone: bookingPayer.phone, email: bookingPayer.email }).from(bookingPayer).where(inArray(bookingPayer.bookingId, ids)),
        db.select({ id: payment.id, bookingId: payment.bookingId, payerId: payment.payerId, reference: payment.reference, purpose: payment.purpose, amountPesewas: payment.amountPesewas, status: payment.status, channel: payment.channel, paidAt: payment.paidAt }).from(payment).where(inArray(payment.bookingId, ids)),
        db.select({ bookingId: paymentRefund.bookingId, paymentId: paymentRefund.paymentId, amountPesewas: sql<number>`(${paymentRefund.amountPesewas} + ${paymentRefund.roundedUpPesewas})::int`, reason: paymentRefund.reason, status: paymentRefund.status, at: paymentRefund.processedAt }).from(paymentRefund).where(inArray(paymentRefund.bookingId, ids)),
        db.select({ bookingId: receipt.bookingId, kind: receipt.kind, channel: receipt.channel, status: receipt.status, sentAt: receipt.sentAt }).from(receipt).where(inArray(receipt.bookingId, ids)),
        db.select({ bookingId: stayOrder.bookingId, what: stayOrderItem.label, people: stayOrderItem.people, date: stayOrderItem.onDate, time: stayOrderItem.startTime, amountPesewas: stayOrderItem.amountPesewas, status: stayOrderItem.status, note: stayOrder.note, orderedAt: stayOrder.createdAt }).from(stayOrderItem).innerJoin(stayOrder, eq(stayOrder.id, stayOrderItem.orderId)).where(inArray(stayOrder.bookingId, ids)).orderBy(stayOrder.createdAt, stayOrderItem.onDate),
        db.select({ bookingId: stayTap.bookingId, what: stayTap.kind, at: stayTap.tappedAt }).from(stayTap).where(and(inArray(stayTap.bookingId, ids), inArray(stayTap.kind, ['arrived', 'left']), eq(stayTap.result, 'applied'))).orderBy(stayTap.tappedAt),
        db.select({ bookingId: bookingNote.bookingId, asked: bookingNote.body, at: bookingNote.createdAt }).from(bookingNote).where(and(inArray(bookingNote.bookingId, ids), isNull(bookingNote.authorId), like(bookingNote.body, `${WISHES_START}%`))).orderBy(bookingNote.createdAt)
      ])
    : [[], [], [], [], [], [], [], []]
  // What they gave each stop after a trip (#742)
  const ratings = await ratingsOfBookings(m.bookings.filter(b => b.organiser).map(b => b.id))
  const answers = await repliesSentTo(m.bookings.filter(b => b.organiser).map(b => b.id))
  const around = await aroundOfBookings(m.bookings.filter(b => b.organiser).map(b => b.id))
  const gates = await gatesOfBookings(m.bookings.filter(b => b.organiser).map(b => b.id))
  // What went wrong on their trips and what was typed about it (#1292): off, their copy says nothing of it
  const incidents = await incidentsAreTheirs() ? await incidentsOfBookings(m.bookings.filter(b => b.organiser).map(b => b.id)) : null
  const memberIds = m.plans.map(p => p.id)
  const [comments, places] = memberIds.length
    ? await Promise.all([
        db.select({ memberId: groupComment.memberId, about: groupComment.target, body: groupComment.body, at: groupComment.createdAt }).from(groupComment).where(and(inArray(groupComment.memberId, memberIds), isNull(groupComment.deletedAt))).orderBy(groupComment.createdAt),
        db.select({ memberId: groupTraveller.memberId, firstName: groupTraveller.firstName, skips: groupTraveller.skips, note: groupTraveller.note }).from(groupTraveller).where(and(inArray(groupTraveller.memberId, memberIds), isNull(groupTraveller.removedAt)))
      ])
    : [[], []]
  const hunts = await huntsOfMembers(memberIds)
  const out = {
    exportedAt: new Date().toISOString(),
    about: `Everything ${siteBrand().name} (sold by 82Brands) holds for this phone number or email. Paystack keeps its own record of each payment; ask Paystack for it. Partners kept a booking's name, number of guests and contact number for at most 30 days.`,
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
        ...(b.organiser ? { contactName: b.contactName, contactPhone: b.contactPhone, contactEmail: b.contactEmail, termsAgreedAt: b.termsAcceptedAt, termsVersion: b.termsAcceptedAt ? (b.termsVersion ?? NOT_RECORDED) : null,
          // What they said to the box for offers as they booked (#1331); null when they weren't asked
          offers: b.offersAgreed == null ? null : { agreed: b.offersAgreed, at: b.offersAt, words: b.offersWording ?? NOT_RECORDED, version: b.offersVersion ?? NOT_RECORDED } } : {}),
        // An airport pick-up's flight, landing time and who was on it (#540): on their own bookings only
        stops: lines.filter(l => l.bookingId === b.id).map(({ bookingId: _b, arrival, trip, ...l }) => ({ ...l, ...(b.organiser && arrival ? { arrival } : {}), ...(b.organiser && trip ? { trip: { from: trip.from, to: trip.to, km: trip.roads.trip, waitHours: trip.waitHours } } : {}) })),
        // What they asked their host for in the planner (#865), on their own bookings only
        askedTheHost: b.organiser ? wishes.filter(w => w.bookingId === b.id).map(({ bookingId: _b, ...w }) => w) : [],
        // What they ordered in their flat (#66), on their own bookings only
        orderedInTheFlat: b.organiser ? flatOrders.filter(o => o.bookingId === b.id).map(({ bookingId: _b, ...o }) => o) : [],
        // Where they said the car finds them (#1307), until it is deleted after the trip
        pickUpGates: gates.filter(g => g.bookingId === b.id).map(({ bookingId: _b, ...g }) => g),
        ratings: ratings.filter(r => r.bookingId === b.id).map(({ bookingId: _b, ...r }) => r),
        // What we wrote back (#1098)
        ourReplies: answers.filter(r => r.bookingId === b.id).map(({ bookingId: _b, ...r }) => r),
        ...(incidents ? { incidents: incidents.filter(i => i.bookingId === b.id).map(({ bookingId: _b, ...i }) => i) } : {}),
        // People around (#935): what they turned on, never who else was there
        peopleAround: around.filter(a => a.bookingId === b.id).map(({ bookingId: _b, ...a }) => a),
        // When the host marked them in and out of the flat (#66)
        arrivedAndLeft: b.organiser ? inOut.filter(o => o.bookingId === b.id).map(({ bookingId: _b, ...o }) => o) : [],
        payers: payers.filter(p => p.bookingId === b.id && mine(p.id)).map(({ id: _i, bookingId: _b, ...p }) => p),
        payments: pays.map(({ id: _i, bookingId: _b, payerId: _p, ...p }) => p),
        refunds: refunds.filter(r => r.bookingId === b.id && payIds.has(r.paymentId)).map(({ bookingId: _b, paymentId: _p, ...r }) => r),
        receipts: b.organiser ? receipts.filter(r => r.bookingId === b.id).map(({ bookingId: _b, ...r }) => r) : []
      }
    }),
    interestSignups: m.signups.map(({ id: _id, ...s }) => ({ ...s, consentWording: s.consentWording ?? NOT_RECORDED, consentVersion: s.consentVersion ?? NOT_RECORDED })),
    // Their own part of each plan, never other members or the link (#515, D231)
    sharedPlans: m.plans.map(p => ({
      occasion: p.theme,
      date: p.date,
      firstName: p.firstName,
      role: p.role,
      // They let the tour organiser have their number (#892, D417)
      organiserMayHaveMyNumber: p.sharePhone,
      joinedAt: p.joinedAt,
      // Their own flights in and home (#644, D298)
      flights: p.flights ?? null,
      // What they asked the host for on the plan (#868)
      askedTheHost: p.wishes ?? [],
      onTheList: places.filter(x => x.memberId === p.id).map(({ memberId: _m, ...x }) => x)[0] ?? null,
      comments: comments.filter(c => c.memberId === p.id).map(({ memberId: _m, ...c }) => c),
      // Their team in the group's hunt, when they said yes to the safety lines and what they found (#934)
      hunts: hunts.filter(h => h.memberId === p.id).map(({ memberId: _m, ...h }) => h)
    })),
    // Plans they asked to join and aren't in (#1130): what they gave, and whether an organiser has answered
    askedToJoin: m.asks.map(a => ({ occasion: a.theme, date: a.date, firstName: a.firstName, whatTheyWrote: a.note, answered: a.state !== 'waiting', theirNumber: a.numberHeld ? 'Kept to tell them the answer' : 'Kept only as a keyed hash, so it can\'t join this plan', askedAt: a.askedAt })),
    albums: await albumsOf(m.key),
    // A surprise for them (#604, D266): what the organisers wrote for them and that their number is held, never the friends or the codes
    // What they and we wrote on WhatsApp in the last 30 days, contact details already taken out (#61, D302)
    whatsAppChat: 'phone' in m.key ? await whatsAppHeld(m.key.phone) : null,
    // Offers about coming back they were sent, found by the number's keyed hash (#1099)
    comeBackMessages: 'phone' in m.key ? await comeBacksHeld(m.key.phone) : [],
    // A business a scout wrote down with their number (#1139): everything but who the scout was
    businessWeVisited: 'phone' in m.key ? await prospectsHeld(m.key.phone) : [],
    // Places they told us of, what came of each, and any tip about a business with this number (#1110)
    tips: 'phone' in m.key ? await tipsHeld(m.key.phone) : null,
    // An agreement signed with it (#1105): one both signed is kept, as our record of the contract
    partnerAgreements: 'phone' in m.key ? await agreementsHeld(m.key.phone) : [],
    surprisesForThem: m.surprises.map(p => ({
      occasion: p.theme,
      date: p.date,
      firstName: p.firstName,
      whatTheirLinkSaid: p.tease,
      whatToWear: p.wear ?? null,
      clues: Object.values(p.clues ?? {}),
      theirNumber: 'Kept only as a keyed hash, so it can\'t join the plan or be sent a code for it',
      albumItemsAdded: p.albumItems
    }))
  }
  const prospects = out.businessWeVisited.length
  await trace({ action: 'guest.exported', userId: by, subject: { type: 'guest' }, facts: { bookings: m.bookings.length, signups: m.signups.length, plans: m.plans.length, surprises: m.surprises.length, prospects, ...(incidents ? { incidents: incidents.length } : {}) } })
  await sayOnBookings('guest.exported', m.bookings, { userId: by })
  return out
}

/** On each of their bookings, so its host reads that its guest's data was given out or forgotten (#1035): the guest's own event says nobody's */
export async function sayOnBookings(action: 'guest.looked_up' | 'guest.exported' | 'guest.forgotten', bookings: Array<{ code: string }>, o: { userId?: string, reason?: string, tx?: Parameters<typeof trace>[1] }) {
  if (action === 'guest.forgotten' && o.tx) await forgetWords(bookings.map(b => b.code), o.tx)
  for (const b of bookings) await trace({ action, userId: o.userId, subject: { type: 'booking', id: b.code }, facts: { reason: o.reason } }, o.tx)
}

/**
 * Forgets a guest: anonymises their bookings, their payer rows, their
 * sign-ups with this phone or email (#348) and their part of shared trip
 * plans (#515). Refused while a booking or a plan is still to come or a
 * refund is on its way, and when what matches isn't what the person was
 * shown. One transaction with its audit entry: the codes and the
 * fields cleared, never the contact.
 */
export async function forgetGuest(q: string, expect: { bookings: number, signups: number, plans?: number, surprises?: number, asks?: number, albumItems?: number }, by: string) {
  const key = guestKey(q)
  if (!key) throw new GuestDataError(400, 'Give a phone number or an email address')
  const m = await matches(key)
  const live = m.bookings.filter(b => b.live)
  if (live.length) throw new GuestDataError(409, 'A booking is still to come or has a refund on its way: forget the guest after the trip, or once it is cancelled and refunded.', { live: live.map(b => b.code) })
  const livePlans = m.plans.filter(p => p.live)
  if (livePlans.length) throw new GuestDataError(409, 'A shared trip plan they are in is still to come: forget them after the trip. Before it, they can tap Leave this plan, which removes their name, number, comments and wishes at once.', { livePlans: livePlans.length })
  const liveSurprises = m.surprises.filter(p => p.live)
  if (liveSurprises.length) throw new GuestDataError(409, 'A surprise for them is still to come: forget them after the trip, or the organisers can turn the surprise off.', { liveSurprises: liveSurprises.length })
  const albumItems = [...m.plans, ...m.surprises].reduce((n, p) => n + p.albumItems, 0)
  if (await reportWaitingOn(m.bookings.filter(b => b.organiser).map(b => b.id))) throw new GuestDataError(409, 'A report about a chat of theirs is waiting to be read: read it in System → People around first.')
  if (m.bookings.length !== expect.bookings || m.signups.length !== expect.signups || m.plans.length !== (expect.plans ?? 0) || m.surprises.length !== (expect.surprises ?? 0) || m.asks.length !== (expect.asks ?? 0) || albumItems !== (expect.albumItems ?? 0)) throw new GuestDataError(409, 'What matches changed since you looked. Search again before forgetting.')
  const sendTo = 'phone' in key ? key.phone : key.email
  const [{ cards }] = (await getAdminDB().execute(sql`select count(*)::int as cards from gift_card where lower(send_to) = lower(${sendTo})`)).rows as [{ cards: number }]
  // Their chat with the business number (#61, D302): held under the number, with or without a booking
  const chats = 'phone' in key ? await whatsAppHeld(key.phone) : null
  const tips = 'phone' in key ? await tipsHeld(key.phone) : null
  if (!m.bookings.length && !m.signups.length && !m.plans.length && !m.surprises.length && !m.asks.length && !cards && !chats && !tips) throw new GuestDataError(404, 'Nothing matches that phone number or email.')
  // Their photos and clips first (#589, D259): a store that refuses stops here, before anything else is forgotten; search again, then forget, to finish it
  const album = await forgetAlbumPeople(m.plans.map(p => p.id), { userId: by }, m.surprises.map(p => p.id))
  if (m.bookings.length || m.signups.length || m.plans.length || m.surprises.length || m.asks.length) await anonymise(m, { userId: by, reason: 'request' }, album)
  // As a spotter (#1110): the number, the name for "Found by" and what waited to be given. Before the cards, so none is made with their number after
  if (tips && 'phone' in key) await forgetSpotters({ phones: [key.phone] }, by, 'request')
  // Gift cards sent to them (#62): the address, names and message go; the card keeps working
  if (cards || tips) {
    await getAdminDB().transaction(async (tx) => {
      await forgetCardContacts({ sendTo }, tx)
      await trace({ action: 'guest.gift_cards_forgotten', userId: by, subject: { type: 'guest' }, facts: { reason: 'request', items: cards } }, tx)
    })
  }
  // The chat's words and number go together, with what ties the message log to them (#61, D302)
  if ('phone' in key) await forgetWhatsApp([key.phone], by)
  return { bookings: m.bookings.map(b => b.code), signups: m.signups.length, plans: m.plans.length, surprises: m.surprises.length, albumItems: album.items, alsoUsed: m.alsoUsed }
}

/**
 * Anonymises what one search found, in one transaction with its audit entry
 * (#348, D125), on request from System → Guests and data. The retention
 * job (#433, D134) clears the same fields per guest. Never deletes a row.
 */
async function anonymise(m: Awaited<ReturnType<typeof matches>>, by: { userId: string, reason: 'request' }, album: { items: number, people: number }) {
  // Their own bookings are anonymised with the organiser's payer row; other people who paid a share keep theirs.
  // On someone else's booking only their own payer row is cleared
  const own = m.bookings.filter(b => b.organiser).map(b => b.id)
  const payerIds = m.bookings.flatMap(b => b.payerIds)
  const now = new Date()
  const clears = await incidentsAreTheirs()
  await getAdminDB().transaction(async (tx) => {
    if (clears) await lockIncidentsOf(tx, own)
    if (own.length) {
      await tx.update(booking).set({ contactName: 'Forgotten guest', contactPhone: null, contactEmail: null, quoteNote: null, requestHash: 'forgotten', ...FORGET_OFFERS, forgottenAt: now }).where(inArray(booking.id, own))
      // Staff notes may name them (#379, D147): the words go, the row and who wrote it stay
      await tx.update(bookingNote).set({ body: 'Cleared when the guest asked to be forgotten.' }).where(inArray(bookingNote.bookingId, own))
      // An airport pick-up's flight number (#540): the landing time and counts stay with the line
      await tx.update(bookingLine).set({ arrival: sql`${bookingLine.arrival} - 'flight'` }).where(and(inArray(bookingLine.bookingId, own), isNotNull(bookingLine.arrival)))
      await forgetTrips(tx, own)
      // What they wrote on orders in their flat (#66): the orders and their money stay
      await tx.update(stayOrder).set({ note: null }).where(inArray(stayOrder.bookingId, own))
      // Where the car fetches them (#1307): their own gate, its photo and its link
      await forgetGates(tx, own)
      // Their words about each stop (#742): the stars stay, and say nothing about who gave them
      await tx.update(tripRating).set(FORGET_WORDS).where(inArray(tripRating.bookingId, own))
      // What we wrote back (#1098), and what waits to be sent
      await forgetReplies(tx, own)
      // People around (#935): their name, what they were up for, their tables and asks
      await forgetAround(tx, own)
      await tx.update(bookingPayer).set({ name: null, phone: null, email: null, forgottenAt: now }).where(and(inArray(bookingPayer.bookingId, own), eq(bookingPayer.isOrganiser, true)))
      // Phones that asked for reminders (#246, D149): ended, and the push address and keys cleared
      await tx.update(pushSubscription).set({ endpoint: sql`'forgotten:' || ${pushSubscription.id}::text`, p256dh: '', auth: '', endedAt: sql`coalesce(${pushSubscription.endedAt}, now())`, endedWhy: 'forgotten' }).where(inArray(pushSubscription.bookingId, own))
    }
    if (payerIds.length) await tx.update(bookingPayer).set({ name: null, phone: null, email: null, forgottenAt: now }).where(inArray(bookingPayer.id, payerIds))
    // A search by email leaves a number's other bookings and sign-ups: the no just cleared may have been its latest answer
    // about offers, and an earlier yes would count again (#1331). So no yes of theirs is left anywhere
    const numbers = [...new Set([...m.bookings.filter(b => b.organiser).map(b => b.contactPhone), ...m.signups.map(s => s.phone)].filter((p): p is string => !!p))]
    if (numbers.length) {
      await tx.update(booking).set(FORGET_OFFERS).where(and(inArray(booking.contactPhone, numbers), isNotNull(booking.offersAgreed)))
      await tx.update(interestSignup).set({ consentOffers: false }).where(and(inArray(interestSignup.phone, numbers), eq(interestSignup.consentOffers, true)))
    }
    if (m.signups.length) {
      await tx.update(interestSignup).set({ name: null, phone: null, email: null, forgottenAt: now }).where(inArray(interestSignup.id, m.signups.map(s => s.id)))
      await forgetGuideWaits(tx, m.signups.map(s => s.id), now)
    }
    // Shared trip plans whose trips are over (#515, D231), as the nightly clear-out does for everyone (D160):
    // their name, number and link key, their comments' words, and their own place on the list's name and note
    const members = m.plans.map(p => p.id)
    if (members.length) {
      // Their plans first, in one order, as leaving and joining lock them (#792): the wishes below change them
      await tx.execute(sql`select id from group_plan where id in (select group_id from group_member where id in (${sql.join(members.map(id => sql`${id}::uuid`), sql`, `)})) order by id for update`)
      await dropHuntPlayers(tx, members)
      await tx.update(groupMember).set({ firstName: 'Guest', phone: null, tokenHash: null, flights: null }).where(inArray(groupMember.id, members))
      await tx.update(groupComment).set({ body: '', deletedAt: now }).where(inArray(groupComment.memberId, members))
      await tx.update(groupTraveller).set({ firstName: 'Guest', note: null }).where(inArray(groupTraveller.memberId, members))
      // What they asked the host for on the plan (#868, D377); the rest of the group's stay
      await tx.update(groupPlan).set({ wishes: wishesWithout(members) })
        .where(and(isNotNull(groupPlan.wishes), inArray(groupPlan.id, tx.select({ id: groupMember.groupId }).from(groupMember).where(inArray(groupMember.id, members)))))
    }
    // Surprises for them, after the trip (#604, D266): as turning the surprise off, the name, the organisers' words, the link and the number's hash go
    if (m.surprises.length) {
      await tx.update(groupPlan).set({ surprise: null, surpriseCode: null, surprisePhoneKey: null }).where(inArray(groupPlan.id, m.surprises.map(p => p.id)))
      // Their unused invites to the album end too (D258); their album member is already gone with their photos (D259)
      for (const p of m.surprises) await endSurpriseInAlbum(tx, p.id)
    }
    // Plans they asked to join (#1130): the request goes. A no, or being taken out, keeps the number's hash alone until the trip is over, or asking to be forgotten would be the way round it
    if (m.asks.length) {
      const kept = m.asks.filter(a => a.state !== 'waiting' && a.state !== 'opened' && a.endsOn >= now.toISOString().slice(0, 10)).map(a => a.id)
      const gone = m.asks.filter(a => !kept.includes(a.id)).map(a => a.id)
      if (kept.length) await tx.update(groupAsk).set({ firstName: NAME_GONE, note: null, phone: null, tokenHash: null }).where(inArray(groupAsk.id, kept))
      if (gone.length) await tx.delete(groupAsk).where(inArray(groupAsk.id, gone))
    }
    // What was typed about an incident of theirs, at once (#1292); off, the night's tidy clears it
    if (clears) await forgetIncidentWords(tx, own)
    // Audited in the same transaction: no guest is forgotten without its entry
    await trace({ action: 'guest.forgotten', userId: by.userId, subject: { type: 'guest' }, facts: { reason: by.reason, bookings: m.bookings.length, signups: m.signups.length, plans: m.plans.length + m.asks.length, surprises: m.surprises.length, photos: album.items } }, tx)
    await sayOnBookings('guest.forgotten', m.bookings, { userId: by.userId, reason: by.reason, tx })
  })
}

/**
 * Gift cards (#62, D170) keep where they were sent, who they're for and from,
 * and the message only to deliver them. Forgetting a guest clears them on
 * cards sent to that phone or email (the card and its balance stay, for
 * whoever holds the code); the retention job clears them on cards bought
 * under a period whose cutoff their use-by date is past. Never deletes a card.
 */
export async function forgetCardContacts(by: { sendTo: string } | { endedBefore: string, boughtFrom: Date | null, boughtTo: Date | null }, tx?: Parameters<typeof forgetCardWords>[1]): Promise<number> {
  if (!tx) return await getAdminDB().transaction(async (own): Promise<number> => await forgetCardContacts(by, own))
  const where = 'sendTo' in by
    ? sql`lower(send_to) = lower(${by.sendTo})`
    : sql`valid_until < ${by.endedBefore}::date and created_at >= ${by.boughtFrom?.toISOString() ?? '-infinity'}::timestamptz and created_at < ${by.boughtTo?.toISOString() ?? 'infinity'}::timestamptz`
  const r = await tx.execute(sql`update gift_card set send_to = null, recipient_name = null, from_name = null, note = null, updated_at = now() where ${where} and (send_to is not null or recipient_name is not null or from_name is not null or note is not null) returning id`)
  // A reason typed when it was frozen or refunded can name them
  await forgetCardWords(r.rows.map(x => String(x.id)), tx)
  return r.rows.length
}

export const RETENTION_QUEUE = 'guests.retention'

/** One row that carries a guest's contact, for the retention job */
interface ContactRow { kind: 'booking' | 'payer' | 'signup', id: string, phone: string | null, email: string | null, day: string, live: boolean, code: string | null, made: Date, version: string | null }

/**
 * Everything not yet forgotten that carries a phone or email: organisers'
 * bookings, payer rows (on any booking, forgotten or not: a co-payer is a
 * person of their own) and sign-ups. `day` is the last day that counts (a
 * booking's last night or stop, a sign-up's latest consent); `live` is D125's
 * "still to come or money still owed": an open booking whose last day is
 * today or later, or a refund pending or failed. `made` is when it was given,
 * which says how many months it is kept (#664), and `version` the notice a
 * sign-up agreed to. `where` narrows it to one
 * group's contacts inside the forgetting transaction.
 */
async function contactRows(db: Pick<ReturnType<typeof getAdminDB>, 'execute'>, today: string, contacts?: { phones: string[], emails: string[] }) {
  const lastDay = sql`greatest(b.on_date + coalesce(b.nights, 0), (select max(l.on_date) from booking_line l where l.booking_id = b.id))`
  const live = sql`((b.status in (${sql.join(LIVE.map(x => sql`${x}`), sql`, `)}) and ${lastDay} >= ${today}::date)
    or exists (select 1 from payment_refund r where r.booking_id = b.id and r.status in ('pending', 'failed')))`
  // Drizzle spreads a JS array into separate parameters, so a list is joined by hand
  const inList = (col: SQL, values: string[]) => values.length ? sql`${col} in (${sql.join(values.map(v => sql`${v}`), sql`, `)})` : sql`false`
  const only = (phone: SQL, email: SQL) => contacts
    ? sql`and (${inList(phone, contacts.phones)} or ${inList(sql`lower(${email})`, contacts.emails)})`
    : sql``
  const rows = await db.execute(sql`
    select 'booking' as kind, b.id::text as id, b.contact_phone as phone, lower(b.contact_email) as email, ${lastDay}::text as day, ${live} as live, b.code, b.created_at as made, null::text as version
      from booking b where b.forgotten_at is null and (b.contact_phone is not null or b.contact_email is not null) ${only(sql`b.contact_phone`, sql`b.contact_email`)}
    union all
    select 'payer', p.id::text, p.phone, lower(p.email), ${lastDay}::text, ${live}, b.code, p.created_at, null
      from booking_payer p join booking b on b.id = p.booking_id
      where p.forgotten_at is null and not p.is_organiser and (p.phone is not null or p.email is not null) ${only(sql`p.phone`, sql`p.email`)}
    union all
    select 'signup', s.id::text, s.phone, lower(s.email), s.consent_at::date::text, false, null, s.consent_at, s.consent_version
      from interest_signup s where s.forgotten_at is null and (s.phone is not null or s.email is not null) ${only(sql`s.phone`, sql`s.email`)}
    union all
    select 'signup', w.id::text, w.phone, lower(w.email), w.consent_at::date::text, false, null, w.consent_at, w.consent_version
      from guide_wait w where w.forgotten_at is null and (w.phone is not null or w.email is not null) ${only(sql`w.phone`, sql`w.email`)}`)
  return rows.rows.map(r => r as unknown as ContactRow).map(r => ({ ...r, live: Boolean(r.live), made: new Date(r.made) }))
}

/**
 * Groups rows into people: rows that share a phone or an email are one guest
 * (followed to the end: P and E1 on one booking, E1 and P2 on another, P2 on
 * a third). The organiser's payer row goes with their booking.
 */
function guestsOf(rows: ContactRow[]) {
  const parent = new Map<string, string>()
  const find = (x: string): string => { const p = parent.get(x) ?? x; if (p === x) return x; const r = find(p); parent.set(x, r); return r }
  const join = (a: string, b: string) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb) }
  const keys = (r: ContactRow) => [r.phone ? `p:${r.phone}` : null, r.email ? `e:${r.email}` : null].filter((x): x is string => !!x)
  for (const r of rows) { const k = keys(r); for (const x of k) parent.set(x, parent.get(x) ?? x); if (k.length === 2) join(k[0]!, k[1]!) }
  const groups = new Map<string, ContactRow[]>()
  for (const r of rows) { const root = find(keys(r)[0]!); groups.set(root, [...(groups.get(root) ?? []), r]) }
  return [...groups.values()]
}

const contactsOf = (rows: ContactRow[]) => ({
  phones: [...new Set(rows.map(r => r.phone).filter((x): x is string => !!x))],
  emails: [...new Set(rows.map(r => r.email).filter((x): x is string => !!x))]
})
/** Each thing they gave is kept the months it was given under (a sign-up, those of the notice its page showed), so a guest goes only once the last of them is past (#664, D282) */
const decide = (rows: ContactRow[], today: string, eras: RuleEra<RetentionRules>[]) =>
  rows.some(r => r.live) ? 'live' as const : oldEnough(rows.map(r => ({ day: r.day, live: r.live, months: (periodsOfVersion(eras, r.version) ?? eraAt(eras, r.made)).guestMonths })), today) ? 'forget' as const : 'back' as const

/**
 * The monthly retention job (#433, D134): forgets every guest whose last
 * trip and last sign-up are past the months they were given under, the same way a request does
 * (anonymise, never delete), unless they booked, paid a share or signed up
 * again under any phone or email linked to them, or have a trip still to
 * come or money still owed. One guest is everything that shares a phone or
 * an email. Each guest is decided again inside its own transaction, under
 * a lock, so a booking made during the run keeps them. Never logs a phone
 * number or email; one audit entry per guest, with no user and the reason
 * "retention". A dry run counts and changes nothing.
 */
export async function retentionSweep(opts: { today?: string, dryRun?: boolean } = {}) {
  const { today = new Date().toISOString().slice(0, 10), dryRun = false } = opts
  const eras = await retentionEras()
  const months = eras.at(-1)!.rules.guestMonths
  const cutoff = retentionCutoff(today, months)
  const db = getAdminDB()
  const out = { cutoff, dryRun, months, guests: 0, forgotten: 0, bookings: 0, payers: 0, signups: 0, keptCameBack: 0, keptLive: 0 }
  const guests = guestsOf(await contactRows(db, today))
  out.guests = guests.length
  const clears = await incidentsAreTheirs()
  for (const g of guests) {
    const first = decide(g, today, eras)
    if (first === 'live') { out.keptLive++; continue }
    if (first === 'back') { out.keptCameBack++; continue }
    if (dryRun) {
      out.forgotten++
      out.bookings += g.filter(r => r.kind === 'booking').length
      out.payers += g.filter(r => r.kind === 'payer').length
      out.signups += g.filter(r => r.kind === 'signup').length
      continue
    }
    const done = await db.transaction(async (tx) => {
      // One run at a time, and this guest as they are now: a booking made since keeps them
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('guests.retention'))`)
      const now = guestsOf(await contactRows(tx, today, contactsOf(g)))
      const rows = now.flat()
      if (!rows.length || decide(rows, today, eras) !== 'forget') return null
      const ids = (k: ContactRow['kind']) => rows.filter(r => r.kind === k).map(r => r.id)
      const at = new Date()
      const own = ids('booking')
      if (clears) await lockIncidentsOf(tx, own)
      if (own.length) {
        await tx.update(booking).set({ contactName: 'Forgotten guest', contactPhone: null, contactEmail: null, quoteNote: null, requestHash: 'forgotten', ...FORGET_OFFERS, forgottenAt: at }).where(inArray(booking.id, own))
        await tx.update(bookingLine).set({ arrival: sql`${bookingLine.arrival} - 'flight'` }).where(and(inArray(bookingLine.bookingId, own), isNotNull(bookingLine.arrival)))
        await forgetTrips(tx, own)
        await tx.update(stayOrder).set({ note: null }).where(inArray(stayOrder.bookingId, own))
        await forgetGates(tx, own)
        // What they asked their host for in the planner (#865, D354): the guest's own words, so they go too. Staff's notes stay until asked (D147)
        await tx.update(bookingNote).set({ body: 'Cleared with the guest\'s details.' }).where(and(inArray(bookingNote.bookingId, own), isNull(bookingNote.authorId), like(bookingNote.body, `${WISHES_START}%`)))
      // Their words about each stop (#742): the stars stay, and say nothing about who gave them
      await tx.update(tripRating).set(FORGET_WORDS).where(inArray(tripRating.bookingId, own))
      // What we wrote back (#1098), and what waits to be sent
      await forgetReplies(tx, own)
      // People around (#935): their name, what they were up for, their tables and asks
      await forgetAround(tx, own)
        await tx.update(bookingPayer).set({ name: null, phone: null, email: null, forgottenAt: at }).where(and(inArray(bookingPayer.bookingId, own), eq(bookingPayer.isOrganiser, true)))
      }
      if (ids('payer').length) await tx.update(bookingPayer).set({ name: null, phone: null, email: null, forgottenAt: at }).where(inArray(bookingPayer.id, ids('payer')))
      if (ids('signup').length) await tx.update(interestSignup).set({ name: null, phone: null, email: null, forgottenAt: at }).where(inArray(interestSignup.id, ids('signup')))
      await forgetGuideWaits(tx, ids('signup'), at)
      if (clears) await forgetIncidentWords(tx, own)
      const codes = rows.filter(r => r.kind === 'booking').map(r => r.code!)
      const asPayer = rows.filter(r => r.kind === 'payer').map(r => r.code!)
      await trace({ action: 'guest.forgotten', subject: { type: 'guest' }, facts: { reason: 'retention', cutoff, bookings: codes.length, payers: asPayer.length, signups: ids('signup').length } }, tx)
      await sayOnBookings('guest.forgotten', [...codes, ...asPayer].map(code => ({ code })), { reason: 'retention', tx })
      return { bookings: own.length, payers: ids('payer').length, signups: ids('signup').length }
    })
    if (!done) { out.keptCameBack++; continue }
    await forgetWhatsApp(g.map(r => r.phone).filter((p): p is string => !!p), null)
    out.forgotten++
    out.bookings += done.bookings
    out.payers += done.payers
    out.signups += done.signups
  }
  // Gift cards whose use-by date is past the months they were bought under: their contact and message go (#62, #664)
  if (!dryRun) for (const e of eras) await forgetCardContacts({ endedBefore: retentionCutoff(today, e.rules.guestMonths), boughtFrom: e.from, boughtTo: e.to })
  return out
}
