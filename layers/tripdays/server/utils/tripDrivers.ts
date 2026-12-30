import { and, eq, sql } from 'drizzle-orm'
import { booking, tripDriver } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { MessageRetry, notifyGuest, type DispatchResult } from '~~/server/utils/notify'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { gsmText } from '~~/server/utils/sms'
import { trace } from '../../../activity/server/utils/trace'
import { addDays } from '../../../catalogue/shared/utils/stayDates'
import { bookingToken } from '../../../booking/server/utils/bookingLink'
import { linkKeep } from '../../../booking/server/utils/retentionPeriods'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { logLedger } from '../../../messaging/server/utils/notices'
import { normalisePhone } from '../../../themes/shared/utils/contact'
import { ruleLimits } from '../../../rules/server/utils/rulebook'
import { TRIP_DAY_RULES } from '../../shared/utils/tripDayRules'
import { driverMessage } from '../../shared/utils/tripDayWords'
import { accraDay, accraMinute, dayStop, dayStops, GOING_AHEAD, isPickup, minutesOf, ON_IT, pickupWords, plannedTimes, type DayStop } from './dayStops'
import { endCalls } from './dutyCalls'
import { next } from './followUps'

/**
 * Who drives each pick-up (R27, #1112, D474), and whether the guest has it.
 * Entered by the partner that runs it or by whoever is on duty. The guest is
 * told at once when the trip is today or tomorrow, else the evening before
 * (R27's evening time), whether or not R27's playbooks are on: they chase for
 * details nobody has given.
 */
export type TripDriver = typeof tripDriver.$inferSelect
const problem = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })

export const driverOf = async (lineId: string): Promise<TripDriver | null> => (await getAdminDB().select().from(tripDriver).where(eq(tripDriver.bookingLineId, lineId)).limit(1))[0] ?? null
/** The guest has these very details, not an earlier driver's */
export const withTheGuest = (d: TripDriver | null) => !!d && d.toldVersion === d.version

/** Seconds until the guest is told: none from the day before on */
async function tellIn(onDate: string, now: Date): Promise<number> {
  const before = addDays(onDate, -1)
  if (before <= accraDay(now)) return 0
  const { eveAt } = await ruleLimits('R27')
  return Math.max(0, Math.round((Date.parse(`${before}T00:00:00Z`) + Number(eveAt) * 60_000 - now.getTime()) / 1000))
}

export interface DriverInput { name: string, phone: string, car: string }
export async function saveDriver(lineId: string, input: DriverInput, by: { userId: string, partnerId?: string }, now = new Date()) {
  const s = await dayStop(lineId)
  if (!s || (by.partnerId && (s.own || s.runById !== by.partnerId))) throw problem(404, 'Pick-up not found')
  if (!isPickup(s)) throw problem(409, 'This isn\'t a pick-up that is going ahead.')
  if (s.onDate < accraDay(now)) throw problem(409, 'This trip is over.')
  const words = (v: string) => v.replace(/\s+/g, ' ').trim()
  const [name, car, phone] = [words(input.name), words(input.car), normalisePhone(input.phone)]
  if (name.length < 2 || name.length > 80) throw problem(422, 'Give the driver\'s name.')
  if (!phone) throw problem(422, 'Give the driver\'s phone number, like 024 123 4567.')
  if (car.length < 2 || car.length > 80) throw problem(422, 'Say which car: its make, colour and number plate.')
  const wait = await tellIn(s.onDate, now)
  return getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select id from booking_line where id = ${lineId}::uuid for update`)
    const [had] = await tx.select().from(tripDriver).where(eq(tripDriver.bookingLineId, lineId)).limit(1)
    if (had && had.name === name && had.phone === phone && had.car === car) return { version: had.version, told: withTheGuest(had), changed: false }
    const now2 = { name, phone, car, byPartner: !!by.partnerId, enteredBy: by.userId, updatedAt: new Date() }
    const [d] = had
      ? await tx.update(tripDriver).set({ ...now2, version: had.version + 1, toldByHand: false }).where(eq(tripDriver.id, had.id)).returning()
      : await tx.insert(tripDriver).values({ organizationId: s.hostId, bookingLineId: lineId, ...now2 }).returning()
    await trace({ action: 'tripdays.driver_saved', userId: by.userId, subject: { type: 'booking', id: s.code }, facts: { line: lineId, by: by.partnerId ? 'partner' : 'staff', version: d!.version } }, tx)
    await next({ do: 'tell-driver', line: lineId, version: d!.version }, wait, tx)
    return { version: d!.version, told: false, changed: true }
  })
}

const REACHED = new Set(['sent', 'unclear', 'held'])
const wentTo = (o: DispatchResult['outcomes']) => Object.values(o).some(x => REACHED.has(String(x)))

/** Sends the guest their driver, once for each version. Thrown again when a channel refused and none took it, so the job tries later */
export async function tellGuestOfDriver(lineId: string, version: number): Promise<string> {
  const db = getAdminDB()
  const [s, d] = [await dayStop(lineId), await driverOf(lineId)]
  if (!s || !d || d.version !== version || withTheGuest(d) || !isPickup(s) || s.onDate < accraDay()) return 'nothing to tell'
  // Moved to a later day since: its own evening before
  const wait = await tellIn(s.onDate, new Date())
  if (wait) {
    await next({ do: 'tell-driver', line: lineId, version }, wait)
    return 'told the evening before'
  }
  const [b] = await db.select().from(booking).where(eq(booking.id, s.bookingId)).limit(1)
  if (!b || b.forgottenAt) return 'nobody to tell'
  const r = receiptSettings()
  const at = (await plannedTimes([s])).get(lineId)
  const m = driverMessage({ code: b.code, link: `${r.base}/booking/${b.code}?token=${encodeURIComponent(bookingToken(b.id, b.onDate, await linkKeep()))}`, onDate: at?.date ?? s.onDate, pickup: pickupWords(at), driver: d, brand: r.brand })
  const target = { bookingId: b.id, code: b.code, audience: 'guest' as const, kind: 'driver_details' as const, subject: `${lineId}:${version}` }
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
  const [d] = await getAdminDB().update(tripDriver).set({ toldVersion: version, toldAt: new Date(), toldByHand: !!by }).where(and(eq(tripDriver.bookingLineId, s.lineId), eq(tripDriver.version, version), sql`${tripDriver.toldVersion} is distinct from ${version}`)).returning()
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
 * R27: today's pick-ups still to come whose guest hasn't their driver, and
 * tomorrow's that start before the details are due on the morning: those are
 * asked for the evening before, or they would come too late (D474).
 */
export async function driversWaiting(now = new Date()): Promise<{ today: PickupWait[], early: PickupWait[], pickups: number }> {
  const [today, tomorrow, minute] = [accraDay(now), addDays(accraDay(now), 1), accraMinute(now)]
  const { by } = await ruleLimits('R27')
  const stops = (await dayStops(sql`l.on_date between ${today}::date and ${tomorrow}::date and ${GOING_AHEAD} and ${ON_IT} and p.kind = 'transfer' and b.forgotten_at is null`))
  const times = await plannedTimes(stops)
  const out = { today: [] as PickupWait[], early: [] as PickupWait[], pickups: 0 }
  for (const s of stops) {
    const at = times.get(s.lineId)
    const [date, time] = [at?.date ?? s.onDate, at?.time || s.startTime]
    const starts = minutesOf(time)
    if (date === today && (starts == null || starts > minute)) {
      out.pickups++
      if (!withTheGuest(await driverOf(s.lineId))) out.today.push({ lineId: s.lineId, time })
    }
    else if (date === tomorrow && starts != null && starts < Number(by) && !withTheGuest(await driverOf(s.lineId))) out.early.push({ lineId: s.lineId, time })
  }
  return out
}

/** A driver's name, number and car, some days after the trip */
export async function clearOldDrivers(): Promise<number> {
  const { driverDays } = await rulesNow(TRIP_DAY_RULES)
  const rows = (await getAdminDB().execute(sql`delete from trip_driver d using booking_line l where l.id = d.booking_line_id and l.on_date < current_date - make_interval(days => ${driverDays}) returning d.id`)).rows
  if (rows.length) await trace({ action: 'tripdays.drivers_cleared', level: 'platform', facts: { items: rows.length } })
  return rows.length
}

/** A partner's own pick-ups from today on, for its Drivers page: no guest, no price */
export async function partnerPickups(partnerId: string, now = new Date()) {
  const stops = (await dayStops(sql`l.supplier_organization_id = ${partnerId}::uuid and l.organization_id <> ${partnerId}::uuid and p.kind = 'transfer' and l.on_date >= ${accraDay(now)}::date and ${GOING_AHEAD} and ${ON_IT} and b.forgotten_at is null`)).slice(0, 100)
  const times = await plannedTimes(stops)
  const { by } = await ruleLimits('R27')
  const pickups = []
  for (const s of stops) {
    const d = await driverOf(s.lineId)
    const at = times.get(s.lineId)
    pickups.push({ lineId: s.lineId, code: s.code, label: s.label, date: at?.date ?? s.onDate, time: at?.time || s.startTime, units: s.units, unitLabel: s.unitLabel, surprise: s.surprise, driver: d ? { name: d.name, phone: d.phone, car: d.car, withGuest: withTheGuest(d) } : null })
  }
  return { by: Number(by), pickups }
}
