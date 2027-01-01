import { and, eq, gte, inArray, isNotNull, isNull, lte, ne, sql } from 'drizzle-orm'
import { booking, bookingLine, organization, product, rideCar, tripDriver, vehicle } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { notifyGuest } from '~~/server/utils/notify'
import { emailAboutOrg, ownersAndAdmins } from '~~/server/utils/orgEmail'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { gsmText } from '~~/server/utils/sms'
import { trace } from '../../../activity/server/utils/trace'
import { bookingToken } from '../../../booking/server/utils/bookingLink'
import { linkKeep } from '../../../booking/server/utils/retentionPeriods'
import { raiseAttention } from '../../../booking/server/utils/attention'
import { tripTotal } from '../../../booking/shared/utils/payments'
import { lineNetPesewas } from '../../../booking/shared/utils/payouts'
import { shortDay } from '../../../booking/shared/utils/partnerPortal'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { fleetCars } from '../../../catalogue/server/utils/fleetSale'
import { fleetSettings } from '../../../catalogue/server/utils/fleetStore'
import { priceInCar } from '../../../catalogue/server/utils/ridePriceQuote'
import { carGoes, typeOf, whyNotWords } from '../../../catalogue/shared/utils/fleet'
import { formatCedis } from '../../../catalogue/shared/utils/money'
import { addDays } from '../../../catalogue/shared/utils/stayDates'
import { VEHICLE_KINDS, type VehicleKind } from '../../../catalogue/shared/utils/vehicles'
import { logLedger } from '../../../messaging/server/utils/notices'
import { askAsPerson } from '../../../rules/server/approvals/approvals'
import { ruleLimits } from '../../../rules/server/utils/rulebook'
import { normalisePhone } from '../../../themes/shared/utils/contact'
import { smallerCarWords, rideCarWords, clockOf, driverLine, fitOf, outFor, overlaps, type CarFit, type Span } from '../../shared/utils/rideCar'
import { TRIP_DAY_RULES } from '../../shared/utils/tripDayRules'
import { newsMessage } from '../../shared/utils/tripDayWords'
import { accraDay, dayStop, dayStops, GOING_AHEAD, isPickup, ON_IT, plannedTimes, type DayStop } from './dayStops'
import { next } from './followUps'
import { paidForStop } from '../../shared/utils/paidForStop'
import { refundParts, type Part } from './remedies'
import { standingCars, type StandingCar } from './rideCarRead'
import { driverSettled, entersDriver, keepDriver, partnerPickups, secondsToTell, tellTimes } from './tripDrivers'
import { driversOf } from './driverRead'

/**
 * Which car goes for a booked ride (#1123, D533, D534): what its owner can
 * send, the choice, a smaller car's question to the guest and its answer, and
 * the rides with no car yet. The only writer of `ride_car`. A car or a driver
 * out at that time is refused here whatever the page showed. Elsewhere a
 * choice is only ended (a driver typed over it) or a driver's name cleared,
 * both in `tripDrivers.ts`. No amount, size
 * or fit is taken from a request: each is worked out again.
 */
type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
const problem = (statusCode: number, statusMessage: string, data?: unknown) => createError({ statusCode, statusMessage, data })
const asDate = (d: unknown) => String(d).slice(0, 10)

/** What a stop was sold as, which the day's own row doesn't say */
interface Sold { line: typeof bookingLine.$inferSelect, product: typeof product.$inferSelect, guests: number }
async function soldOf(lineIds: string[]): Promise<Map<string, Sold>> {
  if (!lineIds.length) return new Map()
  const rows = await getAdminDB().select({ line: bookingLine, product, guests: booking.guests }).from(bookingLine).innerJoin(product, eq(product.id, bookingLine.productId)).innerJoin(booking, eq(booking.id, bookingLine.bookingId)).where(inArray(bookingLine.id, lineIds))
  return new Map(rows.map(r => [r.line.id, { ...r, guests: r.line.arrival?.people ?? r.line.guests ?? r.guests }]))
}
const kindOf = (v: string | null): VehicleKind => VEHICLE_KINDS.find(k => k === v) ?? 'car'

/** What each of a ride's cars may be no smaller than: what was booked, or the smaller one its guest has said yes to already, whose price they pay. `off`: how much less that is, so a second yes gives back only what is new */
async function sizesOf(lineIds: string[], types: Awaited<ReturnType<typeof fleetSettings>>['types']) {
  const rows = lineIds.length
    ? await getAdminDB().select({ line: rideCar.bookingLineId, no: rideCar.no, type: vehicle.type, seats: vehicle.seats, net: rideCar.netPesewas, off: rideCar.offPesewas }).from(rideCar).innerJoin(vehicle, eq(vehicle.id, rideCar.vehicleId))
        .where(and(inArray(rideCar.bookingLineId, lineIds), eq(rideCar.fit, 'smaller'), eq(rideCar.status, 'chosen'))).orderBy(rideCar.answeredAt)
    : []
  return new Map(rows.map(r => [`${r.line} ${r.no}`, { kind: typeOf(types, r.type).kind, seats: r.seats, net: r.net, off: r.off ?? 0 }]))
}

/** How long each ride has its car out, by the time the guest's own plan has now */
async function spansOf(stops: DayStop[], sold: Map<string, Sold>): Promise<Map<string, Span>> {
  const [times, { rideGapMinutes, rideUnknownMinutes }] = await Promise.all([plannedTimes(stops), rulesNow(TRIP_DAY_RULES)])
  return new Map(stops.map((s) => {
    const [at, t] = [times.get(s.lineId), sold.get(s.lineId)?.line.trip]
    return [s.lineId, outFor({ date: at?.date ?? s.onDate, time: at?.time || s.startTime, road: t?.roads.minutes ?? null, waitHours: t?.waitHours ?? null, byDay: t?.how === 'day', minutes: sold.get(s.lineId)?.product.durationMinutes ?? null }, { gapMinutes: rideGapMinutes, unknownMinutes: rideUnknownMinutes })]
  }))
}

interface Out { line: string, no: number, vehicleId: string, phone: string | null, name: string | null, span: Span, /** Chosen when */ at: number }
/** This owner's cars and drivers that are out around a day, whichever host's ride they are on */
async function outAround(ownerId: string, from: string, to = from): Promise<Out[]> {
  const near = await getAdminDB().selectDistinct({ line: rideCar.bookingLineId }).from(rideCar).where(and(eq(rideCar.ownerId, ownerId), isNull(rideCar.endedAt), gte(rideCar.forDate, addDays(from, -2)), lte(rideCar.forDate, addDays(to, 2))))
  if (!near.length) return []
  const stops = (await dayStops(sql`l.id in (${sql.join(near.map(n => sql`${n.line}::uuid`), sql`, `)}) and ${GOING_AHEAD} and ${ON_IT}`))
  const ids = stops.map(s => s.lineId)
  const [cars, sold] = [await standingCars(ids), await soldOf(ids)]
  const spans = await spansOf(stops, sold)
  return cars.filter(c => c.state !== 'lapsed').map(c => ({ line: c.bookingLineId, no: c.no, vehicleId: c.vehicleId, phone: c.driverPhone, name: c.driverName, span: spans.get(c.bookingLineId)!, at: c.createdAt.getTime() }))
}
const until = (o: Out, day: string) => asDate(new Date(o.span.until).toISOString()) > day ? 'all day' : `until ${clockOf(o.span.until)}`

export interface CarChoice { id: string, plate: string, words: string, kind: VehicleKind, seats: number, bigBags: number, fit: CarFit, /** Why it can't go; null when it can */ why: string | null, /** Chosen for this ride now */ now: boolean, /** A smaller car's: what its owner is paid and the guest gets back */ paid: number | null, back: number | null, /** Before any offer code, all its yeses together */ off: number | null }
interface Ready { s: DayStop, sold: Sold, no: number, people: number, booked: { kind: VehicleKind, seats: number, net: number | null, off: number }, choices: CarChoice[], out: Out[], /** Every choice that stood as this was read */ standing: Set<string>, span: Span, mine: StandingCar[], askUntil: number, whyNotAsk: string | null, lineNet: number | null }

/** When a question to the guest closes: the evening before, at R27's own time */
async function askCloses(date: string) {
  const { eveAt } = await ruleLimits('R27')
  return Date.parse(`${addDays(date, -1)}T00:00:00Z`) + Number(eveAt) * 60_000
}
const fewer = (n: number) => `${n} ${n === 1 ? 'seat' : 'seats'}`

const unknown = 'We can\'t work out what this ride costs in it, so ring us first'
/**
 * What a smaller car changes (D534): its owner's pay, never more than now, and
 * what goes back to the guest, which is only what is new since an earlier yes,
 * and of an offer code's price the part they paid. In words when it can't be
 * asked: no price, or money that couldn't be sent back as the booking stands.
 */
async function smallerSum(db: Db, b: typeof booking.$inferSelect, sold: Sold, was: { net: number | null, off: number }, v: typeof vehicle.$inferSelect, now: Date): Promise<{ paid: number | null, off: number, back: number } | string> {
  const unit = sold.line.unitPricePesewas
  const price = unit == null ? null : await priceInCar({ product: sold.product, trip: sold.line.trip, car: { type: v.type, seats: v.seats, price: v.price } })
  if (!price) return unknown
  const paid = was.net == null || price.netPesewas == null ? null : Math.min(was.net, price.netPesewas)
  const off = Math.max(was.off, unit! - price.guestPesewas)
  if (off === was.off) return { paid, off, back: 0 }
  const [{ orders }] = (await db.execute(sql`select coalesce(sum(amount_pesewas) filter (where stay_order_id is not null and status = 'accepted'), 0)::int as orders from booking_line where booking_id = ${b.id}::uuid`)).rows as [{ orders: number }]
  const back = paidForStop({ amountPesewas: off - was.off }, { totalPesewas: tripTotal(b), discountPesewas: b.discountPesewas, ordersPesewas: orders - b.inStayPesewas, onDate: b.onDate }, accraDay(now))
  // The same look the yes takes: asked only for what could go back today
  try { await refundParts(db, b, back, now) }
  catch { return 'What the guest has paid so far couldn\'t be sent back for it, so ring us first' }
  return { paid, off, back }
}

async function readyFor(lineId: string, no: number, orgId: string, now: Date): Promise<Ready> {
  const s = await dayStop(lineId)
  if (!s || !entersDriver(s, orgId)) throw problem(404, 'Pick-up not found')
  if (!isPickup(s)) throw problem(409, 'This isn\'t a pick-up that is going ahead.')
  if (s.onDate < accraDay(now)) throw problem(409, 'This trip is over.')
  const db = getAdminDB()
  const [owner] = await db.select().from(organization).where(eq(organization.id, s.runById)).limit(1)
  const sold = (await soldOf([lineId])).get(lineId)
  if (!owner || !sold) throw problem(404, 'Pick-up not found')
  const units = Math.max(1, sold.line.units ?? 1)
  if (no > units) throw problem(404, 'This ride has fewer cars than that.')
  const standing = new Set((await db.select({ id: rideCar.id }).from(rideCar).where(and(eq(rideCar.ownerId, owner.id), isNull(rideCar.endedAt)))).map(r => r.id))
  const settings = await fleetSettings(owner)
  const [cars, rows, mine, sizes, out, spans] = await Promise.all([
    fleetCars(db, [owner.id]), db.select().from(vehicle).where(and(eq(vehicle.organizationId, owner.id), isNull(vehicle.retiredAt))),
    standingCars([lineId], now), sizesOf([lineId], settings.types), outAround(owner.id, s.onDate), spansOf([s], new Map([[lineId, sold]]))
  ])
  const booked = sizes.get(`${lineId} ${no}`) ?? { kind: kindOf(sold.product.vehicle), seats: sold.product.maxGuests ?? 1, net: sold.line.unitNetPesewas, off: 0 }
  const span = spans.get(lineId)!
  // Everyone still has a seat: this car and the ride's others, chosen or as booked
  const others = Array.from({ length: units }, (_, i) => i + 1).filter(n => n !== no).reduce((n, i) => n + (mine.find(c => c.no === i && c.state !== 'lapsed')?.seats ?? sizes.get(`${lineId} ${i}`)?.seats ?? sold.product.maxGuests ?? 1), 0)
  const needs = sold.guests - others
  const askUntil = await askCloses(s.onDate)
  const [b] = await db.select().from(booking).where(eq(booking.id, s.bookingId)).limit(1)
  const whyNotAsk = askUntil <= now.getTime() ? 'Too late to ask the guest about a smaller one' : b?.onCreditAt ? 'A company pays for this ride on its account: ring us about a smaller one' : null
  const unitNow = sold.line.unitPricePesewas
  // Alike cars cost the same, and an owner may have two hundred
  const sums = new Map<string, Promise<{ paid: number | null, off: number, back: number } | string>>()
  const sumIn = (v: typeof rows[number]) => {
    const key = JSON.stringify([v.type, v.seats, v.price])
    if (!sums.has(key)) sums.set(key, smallerSum(db, b!, sold, booked, v, now))
    return sums.get(key)!
  }
  const choices: CarChoice[] = []
  for (const v of [...rows].sort((a, c) => a.seats - c.seats || a.plateKey.localeCompare(c.plateKey))) {
    const kind = typeOf(settings.types, v.type).kind
    const fit = fitOf(booked, { kind, seats: v.seats })
    const busy = out.find(o => o.vehicleId === v.id && !(o.line === lineId && o.no === no) && overlaps(o.span, span))
    const goes = carGoes(cars.find(c => c.id === v.id)!, settings.needs, s.onDate)
    let [paid, back, off]: [number | null, number | null, number | null] = [null, null, null]
    let why = !goes.ok ? whyNotWords(goes, shortDay) : busy ? `Out ${until(busy, s.onDate)}` : v.seats < needs ? `${fewer(v.seats)}, and they need ${needs}` : null
    if (!why && fit === 'smaller') {
      const sum = whyNotAsk ?? await sumIn(v)
      if (typeof sum === 'string') why = sum
      else ({ paid, back, off } = sum)
    }
    choices.push({ id: v.id, plate: v.plate, words: rideCarWords(v), kind, seats: v.seats, bigBags: v.bigBags, fit, why, now: mine.some(c => c.no === no && c.vehicleId === v.id && c.state !== 'lapsed'), paid, back, off })
  }
  return { s, sold, no, people: sold.guests, booked, choices, out, standing, span, mine, askUntil, whyNotAsk, lineNet: lineNetPesewas(sold.line) }
}

/** What an owner can send for a ride, and who can drive it: the page's own list */
export async function carChoices(lineId: string, no: number, orgId: string, now = new Date()) {
  const r = await readyFor(lineId, no, orgId, now)
  const at = (await plannedTimes([r.s])).get(lineId)
  const { driverDays } = await rulesNow(TRIP_DAY_RULES)
  // Who drove for them lately, by their number: one person, whichever way the name was typed last
  const known = await getAdminDB().select({ name: rideCar.driverName, phone: rideCar.driverPhone }).from(rideCar).where(and(eq(rideCar.ownerId, r.s.runById), isNotNull(rideCar.driverPhone), gte(rideCar.forDate, addDays(accraDay(now), -driverDays)))).orderBy(sql`${rideCar.createdAt} desc`).limit(200)
  const drivers = [...new Map([...known].reverse().map(d => [d.phone!, d.name!])).entries()].map(([phone, name]) => {
    const busy = r.out.find(o => o.phone === phone && !(o.line === lineId && o.no === no) && overlaps(o.span, r.span))
    return { name, phone, why: busy ? `Out ${until(busy, r.s.onDate)}` : null }
  }).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 30)
  const current = r.mine.find(c => c.no === no)
  return {
    line: lineId, no, units: Math.max(1, r.sold.line.units ?? 1), label: r.s.label, date: at?.date ?? r.s.onDate, time: at?.time || r.s.startTime, people: r.people, bags: r.sold.line.arrival?.bags ?? null,
    booked: { kind: r.booked.kind, seats: r.booked.seats }, outFrom: clockOf(r.span.from), outUntil: asDate(new Date(r.span.until).toISOString()) > r.s.onDate ? null : clockOf(r.span.until),
    paidNow: r.booked.net, askUntil: new Date(r.askUntil).toISOString(), choices: r.choices, drivers,
    driver: current?.driverName ? { name: current.driverName, phone: current.driverPhone! } : null
  }
}

export interface ChooseInput { no: number, vehicle: string, name: string, phone: string, /** What the page said the guest gets back for a smaller car: another amount now is shown again, never sent */ back?: number | null }
/**
 * The owner's choice. A car like they booked or bigger goes at once; a smaller
 * one is a question to the guest, and until they answer the ride has no car.
 * Two people choosing at once are taken one after the other for each owner,
 * and what was free is looked at again inside.
 */
export async function chooseCar(lineId: string, input: ChooseInput, by: { userId: string, orgId: string }, now = new Date()): Promise<{ asked: boolean }> {
  const name = input.name.replace(/\s+/g, ' ').trim()
  const phone = normalisePhone(input.phone)
  if (name.length < 2 || name.length > 80) throw problem(422, 'Give the driver\'s name.')
  if (!phone) throw problem(422, 'Give the driver\'s phone number, like 024 123 4567.')
  const r = await readyFor(lineId, input.no, by.orgId, now)
  const c = r.choices.find(x => x.id === input.vehicle)
  if (!c) throw problem(404, 'That car isn\'t on your list.')
  if (c.why) throw problem(409, `That car can't go: ${c.why.charAt(0).toLowerCase()}${c.why.slice(1)}.`)
  const driving = r.out.find(o => o.phone === phone && !(o.line === lineId && o.no === input.no) && overlaps(o.span, r.span))
  if (driving) throw problem(409, `${name} is driving another ride then, ${until(driving, r.s.onDate)}. Choose somebody else.`)
  const ask = c.fit === 'smaller'
  if (ask && input.back !== c.back) throw problem(409, 'What the guest would get back has changed. Look at it again, then ask.', { back: c.back })
  const wait = await secondsToTell(r.s, now)
  const moved = await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`ride-cars:${r.s.runById}`}))`)
    await tx.execute(sql`select id from booking_line where id = ${lineId}::uuid for update`)
    const [still] = await tx.select({ onDate: bookingLine.onDate }).from(bookingLine).where(eq(bookingLine.id, lineId)).limit(1)
    if (!still || asDate(still.onDate) !== r.s.onDate) throw problem(409, 'This trip has just moved. Look at it again.')
    // Chosen for something else since we looked: the page shows it as it is now
    const rows = await tx.select({ id: rideCar.id }).from(rideCar)
      .where(and(eq(rideCar.ownerId, r.s.runById), isNull(rideCar.endedAt), gte(rideCar.forDate, addDays(r.s.onDate, -2)), lte(rideCar.forDate, addDays(r.s.onDate, 2)), sql`(${rideCar.vehicleId} = ${c.id}::uuid or ${rideCar.driverPhone} = ${phone})`, sql`not (${rideCar.bookingLineId} = ${lineId}::uuid and ${rideCar.no} = ${input.no})`))
    if (rows.some(x => !r.standing.has(x.id))) return true
    const same = r.mine.find(m => m.no === input.no && m.vehicleId === c.id && m.driverName === name && m.driverPhone === phone && m.state !== 'lapsed')
    if (same) return false
    await tx.update(rideCar).set({ endedAt: now }).where(and(eq(rideCar.bookingLineId, lineId), eq(rideCar.no, input.no), isNull(rideCar.endedAt)))
    const [row] = await tx.insert(rideCar).values({
      organizationId: r.s.hostId, bookingLineId: lineId, no: input.no, ownerId: r.s.runById, vehicleId: c.id, driverName: name, driverPhone: phone, forDate: r.s.onDate, fit: c.fit, chosenBy: by.userId,
      status: ask ? 'asked' : 'chosen', ...(ask ? { netPesewas: c.paid, backPesewas: c.back, offPesewas: c.off, askUntil: new Date(r.askUntil) } : {})
    }).returning()
    await trace({ action: ask ? 'ride.car_asked' : 'ride.car_chosen', userId: by.userId, subject: { type: 'booking', id: r.s.code }, facts: { line: lineId, no: input.no, fit: c.fit } }, tx)
    if (ask) await next({ do: 'ask-guest-car', car: row!.id }, 0, tx)
    await syncDriver(tx, r.s, by, wait)
    return false
  })
  if (moved) throw problem(409, 'Somebody has just chosen that car or driver for another ride. Look at what is free now.')
  return { asked: ask }
}

/** What the guest will be told, kept in step: every car of the ride chosen, or nobody is said to be driving and the ride is chased */
async function syncDriver(tx: Tx, s: DayStop, by: { userId: string | null, orgId?: string }, wait: number) {
  const [line] = await tx.select({ units: bookingLine.units }).from(bookingLine).where(eq(bookingLine.id, s.lineId)).limit(1)
  const cars = await tx.select({ name: rideCar.driverName, phone: rideCar.driverPhone, make: vehicle.make, model: vehicle.model, colour: vehicle.colour, plate: vehicle.plate }).from(rideCar).innerJoin(vehicle, eq(vehicle.id, rideCar.vehicleId))
    .where(and(eq(rideCar.bookingLineId, s.lineId), eq(rideCar.status, 'chosen'), isNull(rideCar.endedAt), eq(rideCar.forDate, s.onDate))).orderBy(rideCar.no)
  if (cars.length < Math.max(1, line?.units ?? 1)) {
    await tx.delete(tripDriver).where(eq(tripDriver.bookingLineId, s.lineId))
    return
  }
  const d = driverLine(cars.map(c => ({ ...c, driverName: c.name, driverPhone: c.phone })))
  // The row has room for one number and eighty letters: the message and the guest's page read every car
  await keepDriver(tx, s, { name: d.name.slice(0, 80), phone: cars[0]!.phone!, car: d.car.slice(0, 80) }, by, wait)
}

/** The message that says there is a question. Its own words, on a template that is approved already */
export async function askGuestAboutCar(id: string): Promise<string> {
  const db = getAdminDB()
  const [r] = await db.select({ r: rideCar, v: vehicle, by: organization.name }).from(rideCar).innerJoin(vehicle, eq(vehicle.id, rideCar.vehicleId)).innerJoin(organization, eq(organization.id, rideCar.ownerId)).where(eq(rideCar.id, id)).limit(1)
  const s = r ? await dayStop(r.r.bookingLineId) : null
  if (!r || !s || r.r.status !== 'asked' || r.r.endedAt || r.r.askUntil! <= new Date() || asDate(r.r.forDate) !== s.onDate || !isPickup(s)) return 'nothing to ask'
  const [b] = await db.select().from(booking).where(eq(booking.id, s.bookingId)).limit(1)
  if (!b || b.forgottenAt) return 'nobody to ask'
  const o = receiptSettings()
  const closes = r.r.askUntil!.toISOString()
  const m = newsMessage({ code: b.code, link: `${o.base}/booking/${b.code}?token=${encodeURIComponent(bookingToken(b.id, b.onDate, await linkKeep()))}`, brand: o.brand, words: smallerCarWords({ by: r.by, car: rideCarWords(r.v), seats: r.v.seats, day: shortDay(s.onDate), back: r.r.backPesewas ? formatCedis(r.r.backPesewas) : null, until: `${closes.slice(11, 16)} on ${shortDay(closes.slice(0, 10))}` }) })
  const target = { bookingId: b.id, code: b.code, audience: 'guest' as const, kind: 'trip_news' as const, subject: `ride-car:${id}` }
  const smsMissing = o.missing.filter(x => x !== 'NUXT_APP_NOTIFY_EMAIL')
  const { summary } = await notifyGuest({
    kind: target.kind, subject: target.subject, booking: { id: b.id, code: b.code, contactEmail: b.contactEmail, contactPhone: b.contactPhone }, payer: { isOrganiser: true, email: null, phone: null }, ledger: logLedger(target),
    content: {
      whatsapp: () => m.template,
      sms: () => smsMissing.length ? { missing: smsMissing } : { text: gsmText(m.sms), label: `trip_news for ${b.code}` },
      email: () => o.missing.length ? { missing: o.missing } : { subject: m.subject, text: m.text, from: `${o.brand.name} <${o.from}>`, idempotencyKey: `ride-car-${id}` }
    }
  })
  return summary
}

/**
 * The guest's answer, from their own booking's link. A yes sends the smaller
 * car, pays its owner that car's price, and asks a person to send the
 * difference back (D534): nothing here moves money.
 */
export async function answerCar(bookingId: string, id: string, yes: boolean, now = new Date()): Promise<{ yes: boolean }> {
  const db = getAdminDB()
  const [was] = await db.select({ line: rideCar.bookingLineId, owner: rideCar.ownerId }).from(rideCar).innerJoin(bookingLine, eq(bookingLine.id, rideCar.bookingLineId)).where(and(eq(rideCar.id, id), eq(bookingLine.bookingId, bookingId))).limit(1)
  const s = was ? await dayStop(was.line) : null
  if (!was || !s) throw problem(404, 'There is no question like that on this booking.')
  const wait = await secondsToTell(s, now)
  const done = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`ride-cars:${was.owner}`}))`)
    // The booking first, as every path that moves its money or its day takes them
    await tx.execute(sql`select id from booking where id = ${bookingId}::uuid for update`)
    await tx.execute(sql`select id from booking_line where id = ${was.line}::uuid for update`)
    const [r] = await tx.select().from(rideCar).where(eq(rideCar.id, id)).for('update').limit(1)
    // The same tap again
    if (r!.answeredAt && (r!.status === 'chosen') === yes) return null
    const [line] = await tx.select().from(bookingLine).where(eq(bookingLine.id, was.line)).limit(1)
    if (r!.status !== 'asked' || r!.endedAt || r!.askUntil! <= now || asDate(r!.forDate) !== asDate(line!.onDate) || !isPickup(s)) throw problem(409, 'This question is closed. The car you booked stays.')
    // Which payments it comes back from, kept with the yes: nobody is promised money that can't go
    let parts: Part[] = []
    if (yes && r!.backPesewas) {
      const [b] = await tx.select().from(booking).where(eq(booking.id, bookingId)).limit(1)
      try { parts = await refundParts(tx, b!, r!.backPesewas, now) }
      catch { throw problem(409, 'What was paid on this booking has changed since you were asked, so I can\'t take your yes here. The car you booked stays for now: message me.') }
    }
    await tx.update(rideCar).set({ status: yes ? 'chosen' : 'declined', answeredAt: now, ...(yes ? parts.length ? { approvals: JSON.stringify({ parts, asked: [] }) } : {} : { endedAt: now }) }).where(eq(rideCar.id, id))
    if (yes) {
      const [agreed] = await tx.select({ net: rideCar.netPesewas }).from(rideCar).where(and(eq(rideCar.bookingLineId, was.line), eq(rideCar.no, r!.no), eq(rideCar.fit, 'smaller'), eq(rideCar.status, 'chosen'), ne(rideCar.id, id))).orderBy(sql`${rideCar.answeredAt} desc`).limit(1)
      const [total, one] = [lineNetPesewas(line!), agreed?.net ?? line!.unitNetPesewas]
      // This one car's pay goes down; the ride's others keep theirs
      if (total != null && one != null && r!.netPesewas != null) await tx.update(bookingLine).set({ netPesewas: total - one + r!.netPesewas }).where(eq(bookingLine.id, was.line))
      await syncDriver(tx, s, { userId: null, orgId: was.owner }, wait)
      if (r!.backPesewas) await next({ do: 'car-money-back', car: id }, 0, tx)
    }
    if (yes) await trace({ action: 'ride.car_agreed', subject: { type: 'booking', id: s.code }, facts: { line: was.line, no: r!.no, amountPesewas: r!.backPesewas } }, tx)
    else await trace({ action: 'ride.car_refused', subject: { type: 'booking', id: s.code }, facts: { line: was.line, no: r!.no } }, tx)
    return r!
  })
  if (done) {
    await emailAboutOrg(await ownersAndAdmins(s.hasLogin || s.own ? s.runById : s.hostId), yes ? `The guest said yes to the smaller car: ${s.label}, ${shortDay(s.onDate)} (${s.code})` : `The guest said no to the smaller car: ${s.label}, ${shortDay(s.onDate)} (${s.code})`, [
      yes ? 'It goes as you chose it.' : 'Send one like they booked, or a bigger one.', '', `{base}/admin/${s.hasLogin || s.own ? s.runBySlug : s.hostSlug}/partner/drivers`
    ], { orgId: was.owner, action: 'ride.car_answer_emailed' })
  }
  return { yes }
}

/**
 * The difference, asked for in System → Approvals as the person who sent the
 * smaller car: somebody else says yes (D451). Once. The guest was promised it,
 * so one that can't be asked for is a person's to settle, never lost.
 */
export async function askCarMoneyBack(id: string): Promise<string> {
  const db = getAdminDB()
  const [found] = await db.select({ r: rideCar, label: bookingLine.label, code: booking.code }).from(rideCar).innerJoin(bookingLine, eq(bookingLine.id, rideCar.bookingLineId)).innerJoin(booking, eq(booking.id, bookingLine.bookingId)).where(eq(rideCar.id, id)).limit(1)
  if (!found || found.r.status !== 'chosen' || !found.r.backPesewas || !found.r.approvals) return 'nothing to give back'
  const { r, label, code } = found
  const kept = JSON.parse(r.approvals!) as { parts: Part[], asked: string[] }
  const tellUs = (why: string) => raiseAttention({ kind: 'refund_not_started', key: `ride-car:${id}`, bookingCode: code, amountPesewas: kept.parts.slice(kept.asked.length).reduce((n, p) => n + p.amountPesewas, 0), detail: `The guest said yes to a smaller car and is owed the difference, which couldn't be asked for in System → Approvals: ${why} Look there first, then send it.` })
  if (!r.chosenBy) {
    await tellUs('whoever sent the car no longer has an account.')
    return 'whoever sent the smaller car has gone: the team was told'
  }
  for (const p of kept.parts.slice(kept.asked.length)) {
    try { kept.asked.push((await askAsPerson('refund', p, `The guest said yes to a smaller car for ${label}, and it costs less.`.slice(0, 300), r.chosenBy)).id) }
    catch (e) {
      await tellUs('it was refused.')
      throw e
    }
    await db.update(rideCar).set({ approvals: JSON.stringify(kept) }).where(eq(rideCar.id, id))
  }
  return `${kept.asked.length} asked for`
}

export interface RideState { /** The cars chosen so far, the owner's own view */ cars: { no: number, vehicle: string, plate: string, words: string, kind: VehicleKind, driver: string | null, phone: string | null, state: StandingCar['state'], askedAt: string | null, back: number | null, /** It was free and could go when it was chosen */ problem: string | null }[], /** The guest said no to this many */ refused: boolean, units: number, booked: { kind: VehicleKind, seats: number }, people: number, bags: number | null, needsCar: boolean }
/** Each ride's cars as its owner reads them, and whether it still needs one. Only for an owner who keeps a list */
export async function rideStates(ownerId: string, stops: DayStop[], now = new Date()): Promise<Map<string, RideState>> {
  const db = getAdminDB()
  const ids = stops.map(s => s.lineId)
  const [owner] = await db.select().from(organization).where(eq(organization.id, ownerId)).limit(1)
  const cars = await fleetCars(db, [ownerId])
  if (!owner || !cars.length || !ids.length) return new Map()
  const settings = await fleetSettings(owner)
  const days = stops.map(s => s.onDate).sort()
  const [mine, sold, sizes, out, no, drivers] = await Promise.all([
    standingCars(ids, now), soldOf(ids), sizesOf(ids, settings.types), outAround(ownerId, days[0]!, days.at(-1)!),
    db.select({ line: rideCar.bookingLineId, no: rideCar.no, at: rideCar.createdAt }).from(rideCar).where(and(inArray(rideCar.bookingLineId, ids), eq(rideCar.status, 'declined'))), driversOf(ids)
  ])
  return new Map(stops.map((s) => {
    const it = sold.get(s.lineId)
    const units = Math.max(1, it?.line.units ?? 1)
    const here = mine.filter(c => c.bookingLineId === s.lineId).map((c) => {
      const goes = cars.find(x => x.id === c.vehicleId)
      const g = goes ? carGoes(goes, settings.needs, s.onDate) : null
      const span = out.find(o => o.line === s.lineId && o.no === c.no)?.span
      // A trip that moved within the day may now cross another: the one chosen last has to be chosen again, and the other still goes
      const first = (o: Out) => o.at < c.createdAt.getTime() || (o.at === c.createdAt.getTime() && `${o.line} ${o.no}` < `${s.lineId} ${c.no}`)
      const clash = span && out.some(o => (o.line !== s.lineId || o.no !== c.no) && first(o) && (o.vehicleId === c.vehicleId || (!!o.phone && o.phone === c.driverPhone)) && overlaps(o.span, span))
      return { no: c.no, vehicle: c.vehicleId, plate: c.plate, words: rideCarWords(c), kind: c.kind, driver: c.driverName, phone: c.driverPhone, state: c.state, askedAt: c.state === 'chosen' ? null : c.createdAt.toISOString(), back: c.backPesewas, problem: !g ? 'It is off your list' : !g.ok ? whyNotWords(g, shortDay) : clash ? 'It is on another ride then' : null }
    })
    const good = here.filter(c => c.state === 'chosen' && !c.problem).length
    // Typed by whoever is on duty, with no car from the list: somebody is driving
    const typed = !here.length && drivers.some(d => d.bookingLineId === s.lineId)
    const booked = sizes.get(`${s.lineId} 1`) ?? { kind: kindOf(it?.product.vehicle ?? null), seats: it?.product.maxGuests ?? 1 }
    return [s.lineId, { cars: here, refused: no.some(n => n.line === s.lineId && !here.some(c => c.no === n.no)), units, booked: { kind: booked.kind, seats: booked.seats }, people: it?.guests ?? 1, bags: it?.line.arrival?.bags ?? null, needsCar: !typed && good < units }] as const
  }))
}

/** Of these rides, those whose owner keeps a list of cars and hasn't chosen one, or chose one that can't go now */
export async function carsNeeded(stops: DayStop[], now = new Date()): Promise<Set<string>> {
  const out = new Set<string>()
  for (const [owner, theirs] of Map.groupBy(stops, s => s.runById)) for (const [line, r] of await rideStates(owner, theirs, now)) if (r.needsCar) out.add(line)
  return out
}
/** R27's other measure: tomorrow's rides with no car */
export async function ridesWithoutCar(now = new Date()): Promise<DayStop[]> {
  const tomorrow = addDays(accraDay(now), 1)
  const stops = await dayStops(sql`l.on_date = ${tomorrow}::date and ${GOING_AHEAD} and ${ON_IT} and p.kind = 'transfer' and b.forgotten_at is null`)
  const need = await carsNeeded(stops, now)
  return stops.filter(s => need.has(s.lineId))
}
/** Whether one ride still needs a car chosen, for its chaser and the note to its host */
export const needsCar = async (s: DayStop, now = new Date()): Promise<boolean> => (await carsNeeded([s], now)).has(s.lineId)
/** Each chosen car that can't go as things are now, as "line no" */
export async function carProblems(lineIds: string[], now = new Date()): Promise<Set<string>> {
  const out = new Set<string>()
  const stops = lineIds.length ? await dayStops(sql`l.id in (${sql.join(lineIds.map(i => sql`${i}::uuid`), sql`, `)})`) : []
  for (const [owner, theirs] of Map.groupBy(stops, s => s.runById)) for (const [line, r] of await rideStates(owner, theirs, now)) for (const c of r.cars) if (c.problem) out.add(`${line} ${c.no}`)
  return out
}

/** For the host: rides its partners run that have no car or driver yet, soonest first */
export async function hostRidesWaiting(hostId: string, now = new Date()) {
  const stops = (await dayStops(sql`l.organization_id = ${hostId}::uuid and l.supplier_organization_id is not null and l.supplier_organization_id <> l.organization_id and p.kind = 'transfer' and l.on_date >= ${accraDay(now)}::date and ${GOING_AHEAD} and ${ON_IT} and b.forgotten_at is null`)).slice(0, 200)
  const out: { lineId: string, code: string, label: string, date: string, time: string, by: string, phone: string | null, asked: boolean }[] = []
  const [times, tells, drivers] = [await plannedTimes(stops), await tellTimes(stops), await driversOf(stops.map(s => s.lineId))]
  for (const [owner, theirs] of Map.groupBy(stops, s => s.runById)) {
    const states = await rideStates(owner, theirs, now)
    for (const s of theirs) {
      const st = states.get(s.lineId)
      const waiting = st ? st.needsCar : !driverSettled(drivers.find(d => d.bookingLineId === s.lineId) ?? null, s.onDate, tells.get(s.lineId)!, now)
      const at = times.get(s.lineId)
      if (waiting) out.push({ lineId: s.lineId, code: s.code, label: s.label, date: at?.date ?? s.onDate, time: at?.time || s.startTime, by: s.runBy, phone: s.phone, asked: !!st?.cars.some(c => c.state === 'asked') })
    }
  }
  return out.sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`))
}

/** The Drivers page: a business's own rides, which car goes for each, and for a host what its partners still have to choose */
export async function driversPage(org: { id: string, isHost: boolean }, now = new Date()) {
  const { by, pickups } = await partnerPickups(org.id, now)
  const ids = pickups.map(p => p.lineId)
  const stops = ids.length ? await dayStops(sql`l.id in (${sql.join(ids.map(i => sql`${i}::uuid`), sql`, `)})`) : []
  const sold = await soldOf(ids)
  const states = new Map<string, RideState>()
  for (const [owner, theirs] of Map.groupBy(stops, s => s.runById)) for (const [k, v] of await rideStates(owner, theirs, now)) states.set(k, v)
  const { eveAt } = await ruleLimits('R27')
  return {
    by, eveAt: Number(eveAt), today: accraDay(now),
    pickups: pickups.map((p) => {
      const it = sold.get(p.lineId)
      const t = it?.line.trip
      return { ...p, trip: t ? { from: t.from.name, to: t.to.name, km: Math.round(t.roads.trip), back: t.waitHours != null } : null, ride: states.get(p.lineId) ?? null, listOnly: !!it?.product.fromFleet }
    }),
    waiting: org.isHost ? await hostRidesWaiting(org.id, now) : []
  }
}
