import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { booking, gate, product, rideCar, tripDriver } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { emailAboutOrg, ownersAndAdmins } from '~~/server/utils/orgEmail'
import { MessageRetry, notifyGuest, type DispatchResult } from '~~/server/utils/notify'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { gsmText } from '~~/server/utils/sms'
import { trace } from '../../../activity/server/utils/trace'
import { addDays } from '../../../catalogue/shared/utils/stayDates'
import { bookingToken } from '../../../booking/server/utils/bookingLink'
import { linkKeep } from '../../../booking/server/utils/retentionPeriods'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { guestGateOpens } from '../../../gates/server/utils/guestGate'
import { logLedger } from '../../../messaging/server/utils/notices'
import { normalisePhone } from '../../../themes/shared/utils/contact'
import { ruleLimits } from '../../../rules/server/utils/rulebook'
import { TRIP_DAY_RULES } from '../../shared/utils/tripDayRules'
import { driverMessage } from '../../shared/utils/tripDayWords'
import { accraDay, accraMinute, dayStop, dayStops, GOING_AHEAD, isPickup, minutesOf, ON_IT, pickupWords, plannedTimes, type DayStop } from './dayStops'
import { endCalls } from './dutyCalls'
import { next } from './followUps'
import { driverOf, type TripDriver } from './driverRead'
import { goingCars } from './rideCarRead'
import { carsNeeded, needsCar } from './rideCars'
import { driverLine, tellAt } from '../../shared/utils/rideCar'

/**
 * Who drives each pick-up (R27, #1112, D474), and whether the guest has it.
 * Entered by the partner that runs it or by whoever is on duty. The guest is
 * told once, two hours before the pick-up (D533), or at once when it is later
 * than that, whether or not R27's playbooks are on: they chase for details
 * nobody has given.
 */
const problem = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })

/** The guest has these very details for this very day: not an earlier driver's, nor the day the trip was on before it moved */
export const withTheGuest = (d: TripDriver | null, onDate: string) => !!d && d.toldVersion === d.version && d.toldFor === onDate

/** When each stop's guest is told: two hours before the pick-up their own plan has, or the morning's check for one with no time */
export async function tellTimes(stops: DayStop[]): Promise<Map<string, number>> {
  if (!stops.length) return new Map()
  const [times, { checkAt }] = await Promise.all([plannedTimes(stops), ruleLimits('R27')])
  return new Map(stops.map((s) => {
    const at = times.get(s.lineId)
    return [s.lineId, tellAt(at?.date ?? s.onDate, at?.time || s.startTime, Number(checkAt))]
  }))
}
/** Seconds until then: none once it has passed */
const tellIn = async (s: DayStop, now: Date): Promise<number> => Math.max(0, Math.round(((await tellTimes([s])).get(s.lineId)! - now.getTime()) / 1000))
/** Nobody has to do anything: the guest has these details, or they are known and go at their time */
export const driverSettled = (d: TripDriver | null, onDate: string, tellsAt: number, now = new Date()) => withTheGuest(d, onDate) || (!!d && now.getTime() < tellsAt)
/** A car chosen that can't go any more settles nothing, whoever was told of it */
export const isSettled = async (s: DayStop, now = new Date()) => !await needsCar(s, now) && driverSettled(await driverOf(s.lineId), s.onDate, (await tellTimes([s])).get(s.lineId)!, now)

/** Whoever runs it says who drives. For its own pick-ups, and a partner's that has no login, that is the host */
export const entersDriver = (s: DayStop, orgId: string) => s.runById === orgId || (s.hostId === orgId && !s.hasLogin)

export interface DriverInput { name: string, phone: string, car: string }
export async function saveDriver(lineId: string, input: DriverInput, by: { userId: string, /** The business entering it: whoever runs the pick-up, or its host when that one has nobody here who can */ orgId?: string }, now = new Date()) {
  const s = await dayStop(lineId)
  if (!s || (by.orgId && !entersDriver(s, by.orgId))) throw problem(404, 'Pick-up not found')
  if (!isPickup(s)) throw problem(409, 'This isn\'t a pick-up that is going ahead.')
  if (s.onDate < accraDay(now)) throw problem(409, 'This trip is over.')
  // Sold from its owner's list (#1118): the car is one of those, looked at and with its papers in date. Whoever is on duty can still write down what came instead
  if (by.orgId && s.productId && (await getAdminDB().select({ f: product.fromFleet }).from(product).where(eq(product.id, s.productId)).limit(1))[0]?.f) throw problem(409, 'Choose one of the cars on the list for this ride.')
  const words = (v: string) => v.replace(/\s+/g, ' ').trim()
  const [name, car, phone] = [words(input.name), words(input.car), normalisePhone(input.phone)]
  if (name.length < 2 || name.length > 80) throw problem(422, 'Give the driver\'s name.')
  if (!phone) throw problem(422, 'Give the driver\'s phone number, like 024 123 4567.')
  if (car.length < 2 || car.length > 80) throw problem(422, 'Say which car: its make, colour and number plate.')
  const wait = await tellIn(s, now)
  return getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select id from booking_line where id = ${lineId}::uuid for update`)
    // Typed over a car chosen from the list: that choice is off, or the guest would read one and be sent another
    await tx.update(rideCar).set({ endedAt: new Date() }).where(and(eq(rideCar.bookingLineId, lineId), isNull(rideCar.endedAt)))
    const [had] = await tx.select().from(tripDriver).where(eq(tripDriver.bookingLineId, lineId)).limit(1)
    if (had && had.name === name && had.phone === phone && had.car === car) return { version: had.version, told: withTheGuest(had, s.onDate), changed: false }
    const version = await keepDriver(tx, s, { name, phone, car }, by, wait)
    return { version, told: false, changed: true }
  })
}
type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]
/** Writes who is driving and the job that tells the guest, together. The stop's row is locked by whoever calls */
export async function keepDriver(tx: Tx, s: DayStop, d: DriverInput, by: { userId: string | null, orgId?: string }, wait: number): Promise<number> {
  const [had] = await tx.select().from(tripDriver).where(eq(tripDriver.bookingLineId, s.lineId)).limit(1)
  const set = { ...d, byPartner: !!by.orgId, enteredBy: by.userId, updatedAt: new Date() }
  const [row] = had
    ? await tx.update(tripDriver).set({ ...set, version: had.version + 1, toldByHand: false }).where(eq(tripDriver.id, had.id)).returning()
    : await tx.insert(tripDriver).values({ organizationId: s.hostId, bookingLineId: s.lineId, ...set }).returning()
  await trace({ action: 'tripdays.driver_saved', userId: by.userId, subject: { type: 'booking', id: s.code }, facts: { line: s.lineId, by: by.orgId ? 'partner' : 'staff', version: row!.version } }, tx)
  await next({ do: 'tell-driver', line: s.lineId, version: row!.version }, wait, tx)
  return row!.version
}
export const secondsToTell = tellIn

/** A car that can't go is looked at again this often until its day is over, or another is chosen */
const LOOK_AGAIN_SECONDS = 15 * 60
const REACHED = new Set(['sent', 'unclear', 'held'])
const wentTo = (o: DispatchResult['outcomes']) => Object.values(o).some(x => REACHED.has(String(x)))

/** Sends the guest their driver, once for each version. Thrown again when a channel refused and none took it, so the job tries later */
export async function tellGuestOfDriver(lineId: string, version: number, waits = false): Promise<string> {
  const db = getAdminDB()
  const [s, d] = [await dayStop(lineId), await driverOf(lineId)]
  if (!s || !d || d.version !== version || withTheGuest(d, s.onDate) || !isPickup(s) || s.onDate < accraDay()) return 'nothing to tell'
  // Moved to a later time since: its own two hours before
  const wait = await tellIn(s, new Date())
  if (wait) {
    await next({ do: 'tell-driver', line: lineId, version }, wait)
    return 'told two hours before'
  }
  // Off the road since, a paper out of date, or on another ride by now: its owner hears once, and the guest is sent nothing that won't come
  if (await needsCar(s)) {
    if (!waits) await emailAboutOrg(await ownersAndAdmins(s.hasLogin || s.own ? s.runById : s.hostId), `The car for ${s.label} can't go now (${s.code})`, [
      'The guest is waiting to hear which car is coming, and the one you chose can\'t go. Choose another now.', '', `{base}/admin/${s.hasLogin || s.own ? s.runBySlug : s.hostSlug}/partner/drivers`
    ], { orgId: s.runById, action: 'ride.car_cant_go_emailed' })
    await next({ do: 'tell-driver', line: lineId, version, waits: true }, LOOK_AGAIN_SECONDS)
    return 'its car can\'t go: its owner was asked for another'
  }
  const [b] = await db.select().from(booking).where(eq(booking.id, s.bookingId)).limit(1)
  if (!b || b.forgottenAt) return 'nobody to tell'
  const r = receiptSettings()
  const at = (await plannedTimes([s])).get(lineId)
  // Chosen from the owner's list: every car of the ride, each with its plate and who drives it
  const cars = await goingCars([lineId])
  const m = driverMessage({ code: b.code, link: `${r.base}/booking/${b.code}?token=${encodeURIComponent(bookingToken(b.id, b.onDate, await linkKeep()))}`, onDate: at?.date ?? s.onDate, pickup: pickupWords(at), driver: cars.length ? driverLine(cars) : d, brand: r.brand })
  const target = { bookingId: b.id, code: b.code, audience: 'guest' as const, kind: 'driver_details' as const, subject: `${lineId}:${version}:${s.onDate}` }
  const smsMissing = r.missing.filter(x => x !== 'NUXT_APP_NOTIFY_EMAIL')
  let outcomes: DispatchResult['outcomes'], again: MessageRetry | null = null
  try {
    ({ outcomes } = await notifyGuest({
      kind: target.kind, subject: target.subject,
      booking: { id: b.id, code: b.code, contactEmail: b.contactEmail, contactPhone: b.contactPhone }, payer: { isOrganiser: true, email: null, phone: null }, ledger: logLedger(target),
      content: {
        whatsapp: () => m.template,
        sms: () => smsMissing.length ? { missing: smsMissing } : { text: gsmText(m.sms), label: `driver_details for ${b.code}` },
        email: () => r.missing.length ? { missing: r.missing } : { subject: m.subject, text: m.text, from: `${r.brand.name} <${r.from}>`, idempotencyKey: `driver-${target.subject}` }
      }
    }))
  }
  catch (e) {
    if (!(e instanceof MessageRetry)) throw e
    again = e
    outcomes = e.outcomes
  }
  if (wentTo(outcomes)) await markTold(s, version, null)
  // One channel has it and another is still to go: the job comes back for that one, and the ledger keeps the first from repeating
  if (again) throw again
  return `driver for ${b.code}: ${Object.entries(outcomes).map(([c, o]) => `${c} ${o}`).join(', ')}`
}

async function markTold(s: DayStop, version: number, by: string | null) {
  const [d] = await getAdminDB().update(tripDriver).set({ toldVersion: version, toldFor: s.onDate, toldAt: new Date(), toldByHand: !!by }).where(and(eq(tripDriver.bookingLineId, s.lineId), eq(tripDriver.version, version), sql`(${!!by} or ${tripDriver.toldVersion} is distinct from ${version} or ${tripDriver.toldFor} is distinct from ${s.onDate}::date)`)).returning()
  if (!d) return false
  await trace({ action: 'tripdays.driver_told', userId: by, subject: { type: 'booking', id: s.code }, facts: { line: s.lineId, version, byHand: !!by } })
  await endCalls(`stop:${s.lineId}`, 'driver_missing')
  return true
}
/** Somebody on duty rang the guest with the details as they are on screen */
export async function toldByHand(lineId: string, version: number, userId: string) {
  const [s, d] = [await dayStop(lineId), await driverOf(lineId)]
  if (!s || !d) throw problem(404, 'Pick-up not found')
  if (d.version !== version) throw problem(409, 'The driver has changed since. Give the guest the new details.')
  await markTold(s, version, userId)
}

export interface PickupWait { lineId: string, time: string }
/**
 * R27: today's pick-ups still to come whose driver nobody has named, or whose
 * guest wasn't told at two hours before, and tomorrow's that start before the
 * details are due on the morning: those are asked for the evening before, or
 * they would come too late (D474).
 */
export async function driversWaiting(now = new Date()): Promise<{ today: PickupWait[], early: PickupWait[], /** Of today's, those that start before the details are even due */ late: PickupWait[], pickups: number }> {
  const [today, tomorrow, minute] = [accraDay(now), addDays(accraDay(now), 1), accraMinute(now)]
  const { by } = await ruleLimits('R27')
  const stops = (await dayStops(sql`l.on_date between ${today}::date and ${tomorrow}::date and ${GOING_AHEAD} and ${ON_IT} and p.kind = 'transfer' and b.forgotten_at is null`))
  const [times, tells, need] = [await plannedTimes(stops), await tellTimes(stops), await carsNeeded(stops, now)]
  const settled = async (s: DayStop) => !need.has(s.lineId) && driverSettled(await driverOf(s.lineId), s.onDate, tells.get(s.lineId)!, now)
  const out = { today: [] as PickupWait[], early: [] as PickupWait[], late: [] as PickupWait[], pickups: 0 }
  for (const s of stops) {
    const at = times.get(s.lineId)
    const [date, time] = [at?.date ?? s.onDate, at?.time || s.startTime]
    const starts = minutesOf(time)
    if (date === today && (starts == null || starts > minute)) {
      out.pickups++
      if (!await settled(s)) {
        out.today.push({ lineId: s.lineId, time })
        if (starts != null && starts < Number(by)) out.late.push({ lineId: s.lineId, time })
      }
    }
    else if (date === tomorrow && starts != null && starts < Number(by) && !await settled(s)) out.early.push({ lineId: s.lineId, time })
  }
  return out
}

/** A driver's name, number and car, some days after the trip. Which car went stays with the car; who drove it goes */
export async function clearOldDrivers(): Promise<number> {
  const { driverDays } = await rulesNow(TRIP_DAY_RULES)
  await getAdminDB().execute(sql`update ride_car set driver_name = null, driver_phone = null where driver_name is not null and for_date < current_date - make_interval(days => ${driverDays})`)
  const rows = (await getAdminDB().execute(sql`delete from trip_driver d using booking_line l where l.id = d.booking_line_id and l.on_date < current_date - make_interval(days => ${driverDays}) returning d.id`)).rows
  if (rows.length) await trace({ action: 'tripdays.drivers_cleared', level: 'platform', facts: { items: rows.length } })
  return rows.length
}

/**
 * The booking layer moves a trip without knowing of drivers. Once a night: a
 * pick-up tomorrow or today whose guest was told of another day, or not yet, is
 * told at its own time
 */
export async function tellMovedDrivers(now = new Date()): Promise<number> {
  const [today, tomorrow] = [accraDay(now), addDays(accraDay(now), 1)]
  const stops = await dayStops(sql`l.on_date between ${today}::date and ${tomorrow}::date and p.kind = 'transfer' and exists (select 1 from trip_driver d where d.booking_line_id = l.id) and ${GOING_AHEAD} and ${ON_IT} and b.forgotten_at is null`)
  const tells = await tellTimes(stops)
  let n = 0
  for (const s of stops) {
    const d = await driverOf(s.lineId)
    if (!d || withTheGuest(d, s.onDate)) continue
    await next({ do: 'tell-driver', line: s.lineId, version: d.version }, Math.max(0, Math.round((tells.get(s.lineId)! - now.getTime()) / 1000)))
    n++
  }
  return n
}

/** The pick-ups a business says the driver of, from today on, for its Drivers page: no guest, no price */
export async function partnerPickups(orgId: string, now = new Date()) {
  const stops = (await dayStops(sql`(l.supplier_organization_id = ${orgId}::uuid or l.organization_id = ${orgId}::uuid) and p.kind = 'transfer' and l.on_date >= ${accraDay(now)}::date and ${GOING_AHEAD} and ${ON_IT} and b.forgotten_at is null`)).filter(s => entersDriver(s, orgId)).slice(0, 100)
  const times = await plannedTimes(stops)
  const { by } = await ruleLimits('R27')
  const pinned = new Map((stops.length ? await getAdminDB().select({ line: gate.bookingLineId }).from(gate).where(inArray(gate.bookingLineId, stops.map(s => s.lineId))) : []).map(g => [g.line!, true]))
  const pickups = []
  for (const s of stops) {
    const d = await driverOf(s.lineId)
    const at = times.get(s.lineId)
    // The guest has said where the car finds them (#1307): the link is asked for by itself, on the day
    const own = pinned.get(s.lineId)
    pickups.push({ gate: own ? { open: guestGateOpens(s.onDate, now) } : null, lineId: s.lineId, code: s.code, label: s.label, date: at?.date ?? s.onDate, time: at?.time || s.startTime, units: s.units, unitLabel: s.unitLabel, surprise: s.surprise, driver: d ? { name: d.name, phone: d.phone, car: d.car, withGuest: withTheGuest(d, s.onDate) } : null })
  }
  return { by: Number(by), pickups }
}
