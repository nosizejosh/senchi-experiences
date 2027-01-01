import { createHash, createHmac } from 'node:crypto'
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { booking, bookingLine, organization, partnerProfile, product, tripContactView, tripEvent, tripShare } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { layoutDay, type LayoutStop, type StopKind } from '../../../catalogue/shared/utils/dayLayout'
import { layoutRulesOf } from '../../../catalogue/shared/utils/plannerRules'
import { TRIP_STATUSES, lineForStop, linesToLayout, tripStops } from '../../shared/utils/tripCard'
import {
  canUndo, contactWindowOpen, familyHeadline, firstName, isLiveDay, latest, shareEndsAt, shareState, statusLabel, tapProblem, tapsFor,
  type EventKind, type LiveStop, type PartnerKind, type TripEvent
} from '../../shared/utils/liveDay'
import { isQuiet } from '../../../themes/shared/utils/occasions'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { LIVE_DAY_RULES } from '../../shared/utils/liveDayRules'
import { stopPlaces, type StopGate } from '../../../gates/server/utils/gates'
import { BookingError } from './submitBooking'
import { isSurprisePlan } from './bookingView'
import { driversOf } from '../../../tripdays/server/utils/driverRead'
import { standingCars } from '../../../tripdays/server/utils/rideCarRead'
import { guestCar, plateOpen, type GuestCar } from '../../../tripdays/shared/utils/rideCar'

/**
 * The trip on the day (#132, D204 to D207). Every status is a tap, kept in
 * trip_event; nothing here reads or keeps a location. docs/code/50-trip-companion.md.
 */

/** Accra's date (GMT all year) */
const today = (now: Date) => now.toISOString().slice(0, 10)

export interface LiveStopOut extends LiveStop {
  /** The meeting place's position, for the guest's phone to compare in the browser (D206); null when the product has none */
  lat: number | null
  lng: number | null
  /** The gate, and where Directions goes (#1307) */
  at: { lat: number, lng: number } | null
  gate: StopGate | null
  /** A transfer partner's business number, on the live day only, for Call */
  phone: string | null
  /** The cars chosen for this ride (#1123): the plate and the driver's number only in D205's window; the guest's own views only */
  cars?: GuestCar[]
  /** Who drives this pick-up, when the switch is on and someone has said (#1289), in D205's window alone (D533); the guest's own views only */
  driver?: { name: string, phone: string, car: string } | null
}

interface LineRow { id: string, productId: string | null, slug: string, label: string, day: number, startTime: string, onDate: string, status: string, supplierId: string | null, arrival: { at: string } | null }

/** A booking's stops with their times (each line's held departure, else the trip card's layout), each tied to its line, with who runs it */
export async function liveStops(b: { id: string, onDate: string, nights: number | null, organizationId?: string }, o: { withPhones?: boolean, /** The guest's own view at this moment: pick-ups carry their cars, and their driver (#1289, #1123) */ driversAt?: Date } = {}): Promise<LiveStopOut[]> {
  const db = getAdminDB()
  const lines: LineRow[] = (await db.select({
    id: bookingLine.id, productId: bookingLine.productId, slug: bookingLine.productSlug, label: bookingLine.label, day: bookingLine.day,
    startTime: bookingLine.startTime, onDate: bookingLine.onDate, status: bookingLine.status, supplierId: bookingLine.supplierOrganizationId, arrival: bookingLine.arrival
  }).from(bookingLine).where(and(eq(bookingLine.bookingId, b.id), isNull(bookingLine.stayOrderId))).orderBy(asc(bookingLine.sortOrder))).map(l => ({ ...l, onDate: String(l.onDate) }))
  const kept = lines.filter(l => l.status !== 'cancelled' && l.status !== 'declined')
  const ids = kept.map(l => l.productId).filter((x): x is string => !!x)
  const products = ids.length
    ? await db.select({ id: product.id, kind: product.kind, durationMinutes: product.durationMinutes, meetingPoint: product.meetingPoint, lat: product.lat, lng: product.lng, pickupWaitMinutes: product.pickupWaitMinutes, airportDropoff: product.airportDropoff })
        .from(product).where(inArray(product.id, ids))
    : []
  const byId = new Map(products.map(p => [p.id, p]))
  const places = await stopPlaces(products)
  // The day as the booking was made: its own System → Planner rules (#661, D275)
  const [madeWith] = await db.select({ rules: booking.rules }).from(booking).where(eq(booking.id, b.id)).limit(1)
  const supplierIds = [...new Set(kept.map(l => l.supplierId).filter((x): x is string => !!x))]
  const orgs = supplierIds.length ? await db.select({ id: organization.id, name: organization.name }).from(organization).where(inArray(organization.id, supplierIds)) : []
  const names = new Map(orgs.map(x => [x.id, x.name]))
  const transferSuppliers = [...new Set(kept.filter(l => byId.get(l.productId ?? '')?.kind === 'transfer').map(l => l.supplierId).filter((x): x is string => !!x))]
  const phones = o.withPhones && transferSuppliers.length
    ? new Map((await db.select({ org: partnerProfile.organizationId, phone: partnerProfile.whatsappContact }).from(partnerProfile).where(inArray(partnerProfile.organizationId, transferSuppliers))).map(r => [r.org, r.phone]))
    : new Map<string, string | null>()
  const rides = o.driversAt ? kept.filter(l => byId.get(l.productId ?? '')?.kind === 'transfer').map(l => l.id) : []
  const pickups = rides.length && (await rulesNow(LIVE_DAY_RULES)).drivers === 'on' ? rides : []
  const cars = (await standingCars(rides, o.driversAt)).filter(c => c.state === 'chosen')
  const drivers = new Map((await driversOf(pickups)).map(d => [d.bookingLineId, { name: d.name, phone: d.phone, car: d.car }]))

  // An airport pick-up's arrivals open the day as in the plan (#540); each arrival keeps its own line
  const layout: LayoutStop[] = linesToLayout(kept.map((l) => {
    const p = byId.get(l.productId ?? '')
    return { slug: l.slug, label: l.label, day: l.day, startTime: l.startTime, kind: (p?.kind ?? null) as StopKind | null, durationMinutes: p?.durationMinutes ?? null, place: p?.lat != null && p?.lng != null ? { lat: p.lat, lng: p.lng } : null, waitMinutes: p?.pickupWaitMinutes ?? null, out: p?.airportDropoff ?? false, arrival: l.arrival ? { at: l.arrival.at, out: l.arrival.out, nextDay: l.arrival.nextDay, ride: l.arrival.ride } : null }
  }))
  const stops = tripStops(layoutDay(layout, { nights: b.nights ?? undefined, ...layoutRulesOf(madeWith?.rules) }), b.onDate, Object.fromEntries(kept.map(l => [l.slug, places.get(l.productId ?? '') ?? null])))
  const out: LiveStopOut[] = []
  for (const s of stops) {
    const line = lineForStop(kept, s)
    if (!line) continue
    const p = byId.get(line.productId ?? '')
    // The departure the booking holds is the partner's own time; the layout's is the plan when none is held (#566)
    const time = /^\d\d:\d\d/.test(line.startTime) ? line.startTime.slice(0, 5) : s.time
    const mine = s.transfer ? cars.filter(c => c.bookingLineId === line.id).map(c => guestCar(c, { date: s.date, time }, o.driversAt!)) : []
    out.push({
      lineId: line.id,
      date: s.date,
      time,
      label: s.label,
      who: names.get(line.supplierId ?? '') ?? 'Your host',
      transfer: s.transfer,
      place: s.place,
      // A partner can tap it; a stop the host runs itself (or nobody named) gets no taps (D205)
      tappable: !!line.supplierId && (!b.organizationId || line.supplierId !== b.organizationId),
      at: s.at ?? null,
      gate: s.gate ?? null,
      lat: p?.lat ?? null,
      lng: p?.lng ?? null,
      phone: s.transfer ? (phones.get(line.supplierId ?? '') ?? null) : null,
      ...(mine.length ? { cars: mine } : {}),
      driver: s.transfer && o.driversAt && plateOpen({ date: s.date, time }, o.driversAt) ? drivers.get(line.id) ?? null : null
    })
  }
  return out
}

/** Every tap on a booking, oldest first */
export async function liveEvents(bookingId: string): Promise<TripEvent[]> {
  const rows = await getAdminDB().select({ id: tripEvent.id, lineId: tripEvent.bookingLineId, kind: tripEvent.kind, minutes: tripEvent.minutes, undoes: tripEvent.undoes, at: tripEvent.createdAt, source: tripEvent.source })
    .from(tripEvent).where(eq(tripEvent.bookingId, bookingId)).orderBy(asc(tripEvent.createdAt), asc(tripEvent.id))
  return rows.map(r => ({ id: r.id, lineId: r.lineId, kind: r.kind as EventKind, minutes: r.minutes, undoes: r.undoes, at: new Date(r.at).toISOString(), source: r.source as 'partner' | 'guest' }))
}

/* ---------- Share my trip (D207) ---------- */

function shareKey(): Buffer {
  const secret = String(useRuntimeConfig().betterAuthSecret || process.env.NUXT_BETTER_AUTH_SECRET || '')
  if (!secret) throw createError({ statusCode: 503, statusMessage: 'Bookings are not configured' })
  return createHmac('sha256', secret).update('senchi-trip-share-v1').digest()
}
/** The link's token, signed from the share's id so the guest's page can show it again; only its hash is stored */
const shareToken = (shareId: string) => createHmac('sha256', shareKey()).update(`share:${shareId}`).digest('base64url').slice(0, 32)
const hashOf = (token: string) => createHash('sha256').update(token).digest('base64url')
export const isShareToken = (t: string) => /^[\w-]{32}$/.test(t)

export interface ShareOut { on: boolean, path: string | null, endsAt: string | null, opened: number }

/** The booking's open link, if any, as the guest sees it */
export async function shareFor(bookingId: string, now = new Date()): Promise<ShareOut> {
  const [s] = await getAdminDB().select().from(tripShare).where(and(eq(tripShare.bookingId, bookingId), isNull(tripShare.stoppedAt))).limit(1)
  if (!s || shareState({ stoppedAt: null, endsAt: s.endsAt.toISOString() }, now) !== 'on') return { on: false, path: null, endsAt: s?.endsAt.toISOString() ?? null, opened: s?.opened ?? 0 }
  return { on: true, path: `/live/${shareToken(s.id)}`, endsAt: s.endsAt.toISOString(), opened: s.opened }
}

type Booked = { id: string, organizationId: string, status: string, onDate: string, nights: number | null, groupPlanId: string | null }

/** Turn sharing on (a new link, or the open one) or off */
export async function setShare(b: Booked, on: boolean, now = new Date()): Promise<ShareOut> {
  const db = getAdminDB()
  if (!on) {
    await db.update(tripShare).set({ stoppedAt: now }).where(and(eq(tripShare.bookingId, b.id), isNull(tripShare.stoppedAt)))
    return { on: false, path: null, endsAt: null, opened: 0 }
  }
  if (!TRIP_STATUSES.has(b.status) || b.status === 'completed') throw new BookingError(409, 'Sharing is for a booked trip that hasn\'t happened yet.')
  if (b.groupPlanId && await isSurprisePlan(b.groupPlanId)) throw new BookingError(409, 'A surprise can\'t be shared: the link could reach the person it\'s for.')
  const stops = await liveStops(b)
  const lastDate = stops.map(s => s.date).sort().at(-1) ?? b.onDate
  const endsAt = new Date(shareEndsAt(lastDate))
  if (endsAt.getTime() < now.getTime()) throw new BookingError(409, 'This trip is over, so there is nothing to share.')
  const current = await shareFor(b.id, now)
  if (current.on) return current
  // An ended link that was never stopped: close it so a new one can open
  await db.update(tripShare).set({ stoppedAt: now }).where(and(eq(tripShare.bookingId, b.id), isNull(tripShare.stoppedAt)))
  const id = uuidv7()
  // Two taps at once: the one-open-link index refuses the second, which then gets the first's link
  await db.insert(tripShare).values({ id, organizationId: b.organizationId, bookingId: b.id, tokenHash: hashOf(shareToken(id)), endsAt }).onConflictDoNothing()
  return shareFor(b.id, now)
}

/** What family sees (D207): the first name, the stops with times and who runs them, where the day is. Nothing else */
export async function familyView(token: string, o: { count: boolean }, now = new Date()) {
  const db = getAdminDB()
  const [s] = await db.select().from(tripShare).where(eq(tripShare.tokenHash, hashOf(token))).limit(1)
  if (!s) return null
  const [b] = await db.select({ id: booking.id, organizationId: booking.organizationId, status: booking.status, themeSlug: booking.themeSlug, onDate: booking.onDate, nights: booking.nights, contactName: booking.contactName, forgottenAt: booking.forgottenAt })
    .from(booking).where(eq(booking.id, s.bookingId)).limit(1)
  if (!b) return null
  const name = b.forgottenAt ? 'Your traveller' : firstName(b.contactName)
  const state = shareState({ stoppedAt: s.stoppedAt?.toISOString() ?? null, endsAt: s.endsAt.toISOString() }, now)
  // Whether to be calm (D95, D355), never which occasion it is
  const quiet = isQuiet(b.themeSlug ?? '')
  if (state !== 'on') return { state, name, quiet }
  // Cancelled or refunded by the host: not the guest stopping it
  if (!TRIP_STATUSES.has(b.status)) return { state: 'called_off' as const, name, quiet }
  if (o.count) await db.update(tripShare).set({ opened: sql`${tripShare.opened} + 1` }).where(eq(tripShare.id, s.id))
  const stops = await liveStops({ id: b.id, onDate: String(b.onDate), nights: b.nights, organizationId: b.organizationId })
  const events = await liveEvents(b.id)
  const head = familyHeadline(name, stops, events, now, await rulesNow(LIVE_DAY_RULES))
  return {
    state: 'on' as const,
    name,
    quiet,
    headline: head.title,
    updated: head.updated,
    live: isLiveDay(stops.map(x => x.date), today(now)),
    stops: stops.map((x) => {
      const last = latest(events, x.lineId)
      return { date: x.date, time: x.time, label: x.label, who: x.who, status: statusLabel(last?.kind, last?.minutes) }
    }),
    endsAt: s.endsAt.toISOString()
  }
}

/* ---------- The guest's live day (D204, D206) ---------- */

/** What the guest's page needs of System → Reminders' live-day rules */
async function liveTimings() {
  const r = await rulesNow(LIVE_DAY_RULES)
  return { lateMinutes: r.lateMinutes, nearMetres: r.nearMetres, endHours: r.endHours }
}

/** What the trip hub needs on the day: the stops, every tap, the share; `live` false outside the day */
export async function guestLive(b: Booked, now = new Date()) {
  if (!TRIP_STATUSES.has(b.status)) return { live: false as const }
  const stops = await liveStops(b, { withPhones: true, driversAt: now })
  const live = isLiveDay(stops.map(s => s.date), today(now))
  if (!live) return { live: false as const }
  const surprise = b.groupPlanId ? await isSurprisePlan(b.groupPlanId) : false
  return {
    live: true as const,
    now: now.toISOString(),
    stops,
    events: await liveEvents(b.id),
    share: await shareFor(b.id, now),
    canShare: !surprise,
    /** Late, near and the day's end, as System → Reminders has them now (#660, D274) */
    timings: await liveTimings()
  }
}

/** The guest checks in at a stop, or takes their check-in back (D206) */
export async function guestCheckin(b: Booked, input: { line: string, how?: 'tap' | 'noticed', undo?: string }, now = new Date()) {
  if (!TRIP_STATUSES.has(b.status)) throw new BookingError(409, 'Check-in opens once you\'re booked.')
  const stops = await liveStops(b)
  if (!isLiveDay(stops.map(s => s.date), today(now))) throw new BookingError(409, 'Check-in opens on the day of the trip.')
  const stop = stops.find(s => s.lineId === input.line)
  if (!stop) throw new BookingError(404, 'That stop isn\'t on this trip.')
  if (stop.transfer) throw new BookingError(409, 'A pick-up has no check-in: your driver taps Picked up.')
  const db = getAdminDB()
  const events = await liveEvents(b.id)
  if (input.undo) {
    if (!canUndo(events, input.undo, 'guest', now) || events.find(e => e.id === input.undo)?.lineId !== stop.lineId) throw new BookingError(409, 'That can\'t be undone now.')
    await db.insert(tripEvent).values({ organizationId: b.organizationId, bookingId: b.id, bookingLineId: stop.lineId, kind: 'undone', undoes: input.undo, source: 'guest' })
  }
  else {
    const last = latest(events, stop.lineId)
    if (last && (last.kind === 'checked_in' || last.kind === 'guests_arrived' || last.kind === 'boarding' || last.kind === 'back')) return { events, already: true }
    await db.insert(tripEvent).values({ organizationId: b.organizationId, bookingId: b.id, bookingLineId: stop.lineId, kind: 'checked_in', how: input.how ?? 'tap', source: 'guest' })
  }
  return { events: await liveEvents(b.id), already: false }
}

/* ---------- The partner's taps (D205) ---------- */

interface PartnerLineRow { id: string, booking_id: string, organization_id: string, on_date: string, start_time: string | null, status: string, booking_status: string, kind: string | null }

/** A line the partner has booked: instant (held), priced by a quote, or one they said yes to; never one still to answer (D205, D169) */
const BOOKED_LINES = ['held', 'quoted', 'accepted']

async function partnerLiveLine(partnerId: string, lineId: string): Promise<PartnerLineRow | null> {
  const [r] = (await getAdminDB().execute(sql`
    select l.id, l.booking_id, l.organization_id, l.on_date::text as on_date, l.start_time, l.status, b.status as booking_status, p.kind
    from booking_line l join booking b on b.id = l.booking_id left join product p on p.id = l.product_id
    where l.id = ${lineId}::uuid and l.supplier_organization_id = ${partnerId}::uuid and b.organization_id <> ${partnerId}::uuid
  `)).rows as unknown as PartnerLineRow[]
  return r ?? null
}

/** A partner taps a stop's status, or takes their last tap back within 2 minutes */
export async function partnerTap(partnerId: string, lineId: string, input: { kind?: string, minutes?: number | null, undo?: string }, userId: string, now = new Date()) {
  const line = await partnerLiveLine(partnerId, lineId)
  if (!line) throw new BookingError(404, 'Stop not found')
  if (!TRIP_STATUSES.has(line.booking_status) || !BOOKED_LINES.includes(line.status)) throw new BookingError(409, 'This stop isn\'t booked.')
  const transfer = line.kind === 'transfer'
  // A pick-up just after midnight opens with its 2-hour window the evening before
  const at = (await laidOutTimes([line.booking_id])).get(lineId)
  const early = transfer && contactWindowOpen({ date: at?.date ?? line.on_date, time: at?.time ?? (line.start_time ?? '').slice(0, 5), transfer }, now)
  if (!isLiveDay([line.on_date], today(now)) && !early) throw new BookingError(409, 'Status taps open on the day of the stop.')
  const db = getAdminDB()
  const events = (await liveEvents(line.booking_id)).filter(e => e.lineId === lineId)
  if (input.undo) {
    if (!canUndo(events, input.undo, 'partner', now)) throw new BookingError(409, 'That tap can\'t be undone now.')
    await db.insert(tripEvent).values({ organizationId: line.organization_id, bookingId: line.booking_id, bookingLineId: lineId, kind: 'undone', undoes: input.undo, source: 'partner', byUserId: userId })
  }
  else {
    const problem = tapProblem(transfer, String(input.kind), input.minutes)
    if (problem) throw new BookingError(400, problem)
    await db.insert(tripEvent).values({
      organizationId: line.organization_id, bookingId: line.booking_id, bookingLineId: lineId,
      kind: input.kind as PartnerKind, minutes: input.kind === 'on_my_way' ? input.minutes! : null, source: 'partner', byUserId: userId
    })
  }
  const after = (await liveEvents(line.booking_id)).filter(e => e.lineId === lineId)
  const last = latest(after, lineId)
  return { lineId, taps: tapsFor(transfer), latest: last, undo: last && canUndo(after, last.id, 'partner', now) ? last.id : null }
}

export interface PartnerTodayStop {
  lineId: string
  code: string
  label: string
  onDate: string
  startTime: string
  units: number | null
  unitLabel: string | null
  transfer: boolean
  taps: PartnerKind[]
  latest: { kind: EventKind, minutes: number | null, at: string, source: 'partner' | 'guest' } | null
  /** The partner's own last tap, while it can still be undone */
  undo: { id: string, until: string } | null
  /** A transfer inside its window: the lead guest's name and phone can be opened (D205) */
  contactOpen: boolean
  surprise: boolean
  /** An airport pick-up's flight and who's on it (#540, D262) */
  arrival: { flight: string, at: string, people: number, childSeats: number, bags: number, out?: true, nextDay?: true } | null
}

/** Each line's laid-out date and time (what the guest sees), for the bookings given */
async function laidOutTimes(bookingIds: string[]): Promise<Map<string, { date: string, time: string }>> {
  const out = new Map<string, { date: string, time: string }>()
  for (const id of [...new Set(bookingIds)]) {
    const b = await bookedFor(id)
    if (!b) continue
    for (const st of await liveStops(b)) out.set(st.lineId, { date: st.date, time: st.time })
  }
  return out
}

/** The partner's stops today (and yesterday's, until the end of today), with their taps */
export async function partnerToday(partnerId: string, now = new Date()): Promise<PartnerTodayStop[]> {
  const d = today(now)
  const y = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10)
  const t = new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10)
  const rows = (await getAdminDB().execute(sql`
    select l.id, l.booking_id, b.code, l.label, l.on_date::text as on_date, l.start_time, l.units, l.unit_label, p.kind, l.arrival,
      exists (select 1 from group_plan gp where gp.id = b.group_plan_id and gp.surprise is not null) as surprise
    from booking_line l join booking b on b.id = l.booking_id left join product p on p.id = l.product_id
    where l.supplier_organization_id = ${partnerId}::uuid and b.organization_id <> ${partnerId}::uuid
      and l.on_date between ${y}::date and ${t}::date
      and b.status in ('awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed')
      and l.status in ('held', 'quoted', 'accepted')
    order by l.on_date, l.start_time, b.code limit 100
  `)).rows as unknown as Array<{ id: string, booking_id: string, code: string, label: string, on_date: string, start_time: string | null, units: number | null, unit_label: string | null, kind: string | null, surprise: boolean, arrival: PartnerTodayStop['arrival'] }>
  if (!rows.length) return []
  const evRows = await getAdminDB().select({ id: tripEvent.id, lineId: tripEvent.bookingLineId, kind: tripEvent.kind, minutes: tripEvent.minutes, undoes: tripEvent.undoes, at: tripEvent.createdAt, source: tripEvent.source })
    .from(tripEvent).where(inArray(tripEvent.bookingLineId, rows.map(r => r.id))).orderBy(asc(tripEvent.createdAt))
  const events: TripEvent[] = evRows.map(r => ({ id: r.id, lineId: r.lineId, kind: r.kind as EventKind, minutes: r.minutes, undoes: r.undoes, at: new Date(r.at).toISOString(), source: r.source as 'partner' | 'guest' }))
  const times = await laidOutTimes(rows.map(r => r.booking_id))
  // Tomorrow's stops only while a pick-up's window is already open (just after midnight)
  const shown = rows.filter(r => r.on_date <= d || (r.kind === 'transfer' && contactWindowOpen({ date: r.on_date, time: times.get(r.id)?.time ?? '', transfer: true }, now)))
  return shown.map((r) => {
    const transfer = r.kind === 'transfer'
    const last = latest(events, r.id)
    const time = times.get(r.id)?.time ?? (r.start_time ?? '').slice(0, 5)
    const undoable = last && last.source === 'partner' && canUndo(events, last.id, 'partner', now)
    return {
      lineId: r.id,
      code: r.code,
      label: r.label,
      onDate: r.on_date,
      startTime: time,
      units: r.units,
      unitLabel: r.unit_label,
      transfer,
      taps: tapsFor(transfer),
      latest: last ? { kind: last.kind, minutes: last.minutes, at: last.at, source: last.source } : null,
      undo: undoable ? { id: last.id, until: new Date(Date.parse(last.at) + 2 * 60_000).toISOString() } : null,
      contactOpen: contactWindowOpen({ date: r.on_date, time, transfer }, now),
      surprise: !!r.surprise,
      arrival: r.arrival ?? null
    }
  })
}

/**
 * The lead guest's first name and phone for a transfer, inside its window
 * (D205). Each view is a row in trip_contact_view; the number is returned to
 * the partner only and never logged or audited.
 */
export async function transferContact(partnerId: string, lineId: string, userId: string, now = new Date()) {
  const db = getAdminDB()
  const [r] = (await db.execute(sql`
    select l.id, l.booking_id, l.organization_id, l.on_date::text as on_date, l.start_time, l.status, p.kind, b.status as booking_status, b.contact_name, b.contact_phone, b.forgotten_at
    from booking_line l join booking b on b.id = l.booking_id left join product p on p.id = l.product_id
    where l.id = ${lineId}::uuid and l.supplier_organization_id = ${partnerId}::uuid and b.organization_id <> ${partnerId}::uuid
  `)).rows as unknown as Array<{ id: string, booking_id: string, organization_id: string, on_date: string, start_time: string | null, status: string, kind: string | null, booking_status: string, contact_name: string, contact_phone: string | null, forgotten_at: string | null }>
  if (!r) throw new BookingError(404, 'Stop not found')
  if (r.kind !== 'transfer') throw new BookingError(403, 'Only a pick-up shows the guest\'s number.')
  if (!TRIP_STATUSES.has(r.booking_status) || !BOOKED_LINES.includes(r.status) || r.forgotten_at) throw new BookingError(409, 'This pick-up isn\'t booked.')
  const at = (await laidOutTimes([r.booking_id])).get(r.id)
  if (!contactWindowOpen({ date: at?.date ?? r.on_date, time: at?.time ?? (r.start_time ?? '').slice(0, 5), transfer: true }, now)) throw new BookingError(403, 'The guest\'s number shows from 2 hours before the pick-up to 2 hours after.')
  await db.insert(tripContactView).values({ organizationId: r.organization_id, bookingLineId: r.id, partnerOrganizationId: partnerId, userId })
  return { firstName: firstName(r.contact_name), phone: r.contact_phone }
}

/** A booking with what the live day needs, by id */
export async function bookedFor(id: string): Promise<Booked | null> {
  const [b] = await getAdminDB().select({ id: booking.id, organizationId: booking.organizationId, status: booking.status, onDate: booking.onDate, nights: booking.nights, groupPlanId: booking.groupPlanId })
    .from(booking).where(eq(booking.id, id)).limit(1)
  return b ? { ...b, onDate: String(b.onDate) } : null
}
