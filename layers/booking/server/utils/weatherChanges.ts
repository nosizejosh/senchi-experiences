/**
 * Weather changes (#590, D261): a weather-hit outdoor stop moved to the next
 * day (on a trip's last day with one more night at the stay), or swapped for
 * an indoor stop of the same host. Each choice is priced by the server before
 * the guest asks (D35, D39); every supplier whose places change says yes (on
 * their Home, or staff record it for them, D168, D229); nothing is charged
 * until the last yes. Then the new places are held under the booking's lock:
 * with nothing to pay or money owed back the change applies at once; with
 * more to pay the guest has until `hold_until`, and the change applies only
 * once the server has verified the payment with Paystack (`settleChangePayment()`,
 * called from `settleCharge()`). Money owed back is sent by the host's owners
 * and admins with two-step sign-in (D104). Messages go through the outbox.
 *
 * A booking paid in shares (#642, D288), when System → Weather offers it: the
 * organiser asks, and pays what is more, or each payer pays their part by
 * their share. Parts wait, held, and the change applies with the last one;
 * short of one at the deadline, nothing changes and every part goes back. A
 * cheaper change shrinks every share and gives each payer back their own.
 */
import { and, asc, desc, eq, inArray, sql, ne, isNotNull, isNull, type SQL } from 'drizzle-orm'
import { booking, bookingLine, bookingPayer, groupPlan, hold, member, moneyAttention, organization, partnerProfile, payment, paymentRefund, product, user as userTable, weatherChange } from '~~/server/database/schema'
import type { WeatherChangeBack, WeatherChangeEvent, WeatherChangePart, WeatherChangeSupplier } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { rulesAsMade } from '../../../shared/shared/utils/ruleSettings'
import { holdNeeds } from '../../shared/utils/holds'
import { resendInstance } from '~~/server/utils/drivers'
import { gsmText } from '~~/server/utils/sms'
import { sendTemplate, sendToPhone } from '~~/server/utils/messageLog'
import { weatherWhatsApp } from '../../../messaging/shared/utils/guestMessages'
import { safeSubject } from '~~/server/utils/outbox'
import { notifyGuest, type Ledger } from '~~/server/utils/notify'
import { planDay } from '../../../catalogue/server/utils/planQuote'
import { addDaysIso, splitPayment } from '../../../catalogue/shared/utils/quote'
import { initializeCheckout, RefundUnclear } from '../../../payments/server/utils/paystack'
import { bookingMoney, nextAttempt, paymentNet, paymentReference, receiptEmail, tripMoney, tripTotal } from '../../shared/utils/payments'
import { splitRefund } from '../../shared/utils/cancel'
import { changeParts, sharesAfterChange, splitPaidInFull, withChanges } from '../../shared/utils/split'
import { groupShares } from '../../shared/utils/groupShares'
import { receiptSettings } from '../../shared/utils/receipt'
import { weatherCrosses, weatherHoursDuring, weatherWorst } from '../../shared/utils/weather'
import { WEATHER_RULES, type WeatherRules } from '../../shared/utils/weatherRules'
import {
  answersState, cantChange, CHANGE_OPEN, changeAskNotice, changeGuestMessage, changeMoney, changePartMessage, changeWords, emailOutcome, names, nextDayOf, nightCountOf, pickSwaps, staysOnLastNight, supplierKey, SWAP_KINDS, swapRefund, swapTakes, TRY_AGAIN_HOURS, TRY_AGAIN_MINUTES, whenWords, earliestDeadline, endedWhy, nightAskedWhy, stopsOfSupplier, stopsFrom,
  type ChangeKind, type ChangeSummary, type Count,
  statusAfterChange
} from '../../shared/utils/weatherChange'
import { attentionRecipients, raiseAttention } from './attention'
import { changeCovers } from './changeCovers'
import { emailOnce, needsCall, phoneOnce, raiseUntold, type Sent } from './sendOnce'
import { bookingToken } from './bookingLink'
import { linkKeep } from './retentionPeriods'
import { refreshBookingTaxes } from './bookingTaxes'
import { changesOwedBack } from './changesOwedBack'
import { getSplitSettings } from './splitSettings'
import { rewardAfter, type TripChange } from '../../../organisers/server/utils/organiserReward'
import { prepareRefund, refundTooSmall, sendPlan, sendRefund, type PreparedRefund } from './refundPayment'
import { changeTemplate } from '../../../messaging/shared/utils/partnerMessages'
import { BookingError } from './submitBooking'
import { lockSlotsAndKin, nightSlot, placesFit } from './staySpace'
import { departuresWithRoom, ensureSlots, forecastHours, groupLooksAgain, dueAgain, takeAgain } from './weatherPlans'
import { CHECKOUT_REUSE_MINUTES } from './startCheckout'
import { settleStayOver } from './transferBack'
import { leftFor } from './owed'
import { brandSignOff } from '../../../themes/shared/utils/siteBrand'

type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type BookingRow = typeof booking.$inferSelect
type LineRow = typeof bookingLine.$inferSelect
type ChangeRow = typeof weatherChange.$inferSelect

const NO_LINE = '00000000-0000-0000-0000-000000000000'
const today = (now: Date) => now.toISOString().slice(0, 10)
const hhmm = (t: string | null | undefined) => (t ?? '').slice(0, 5)

/* ---------------------------------------------------------------- pricing */

/**
 * Whose agreed prices a change is at (#1013, D414): the booking's company's,
 * from the card in force on the trip's first day, as it was booked. None where
 * an offer code took money off: the two never add up (D256).
 */
const agreedFor = (b: Pick<BookingRow, 'organizationId' | 'corporateAccountId' | 'onDate' | 'discountPesewas'>) => b.corporateAccountId && !b.discountPesewas ? { accountId: b.corporateAccountId, organizationId: b.organizationId, onDate: b.onDate } : null

/**
 * A stop's price on one day for the group, or its `share` of it (#829), from the quote engine; null when
 * it can't be priced or isn't open that day. `nights` is one more night on a
 * stay already booked: its fewest nights are for arrivals (#215, D313), so
 * one night is never too short. The booking's own places (the change's hold
 * on that night) don't make it full (#274). A stop's own departures are for
 * the caller to look at, so one that is full for its new number can say so. `places` is how many the same
 * quote takes on each slot, counted as a new booking's are (`holdNeeds()`):
 * what is priced is what is looked for, held and written on the stop (#828,
 * D359).
 */
/** The booking's rides priced by the trip (#1121), which keep their trip and price */
const tripsOf = async (bookingId: string) => tripsOfLines(await getAdminDB().select({ productSlug: bookingLine.productSlug, trip: bookingLine.trip, unitPricePesewas: bookingLine.unitPricePesewas, unitNetPesewas: bookingLine.unitNetPesewas }).from(bookingLine).where(and(eq(bookingLine.bookingId, bookingId), isNotNull(bookingLine.trip))))

async function priceStop(b: Pick<BookingRow, 'id' | 'themeSlug' | 'guests' | 'organizationId' | 'corporateAccountId' | 'onDate' | 'discountPesewas'>, slug: string, date: string, share: number | null, nights?: number) {
  try {
    const plan = await planDay({ theme: b.themeSlug, date, guests: share ?? b.guests, nights, stops: [{ product: slug, day: 0 }] }, { bookingId: b.id }, { agreed: agreedFor(b), trips: await tripsOf(b.id) })
    const line = plan.quote.lines.find(l => l.product === slug)
    const p = plan.products.get(slug)
    if (!line || !p || line.amountPesewas == null || ['closed', nights ? 'full' : 'too_short'].includes(line.availability)) return null
    const scheduled = new Set(plan.stops.filter(s => s.rules.length).map(s => s.product))
    const places = holdNeeds(plan.quote, plan.stops, scheduled).find(n => plan.quote.lines[n.line] === line)?.quantity ?? line.units ?? 1
    return { places, units: line.units, unitLabel: line.unitLabel, unitPricePesewas: line.unitPricePesewas, amountPesewas: line.amountPesewas, nightRates: line.nightRates ?? null, label: line.label, productId: p.id, supplierId: p.supplierOrganizationId, bookingMode: p.bookingMode, priceBasis: p.priceBasis as string, share, ownTerms: p.ownTerms, unitNetPesewas: p.unitNetPesewas, partnerTerms: p.partnerTerms }
  }
  catch {
    return null
  }
}

type Priced = NonNullable<Awaited<ReturnType<typeof priceStop>>>

/** What a change keeps of the quote that priced it (`weather_change.priced`). `count` and `nightCount`: a moved stop, or the stay's one more night, that takes another number than was booked, in words (#828, D359) */
interface PricedChange { stop?: Priced, stay?: Priced, /** One more night at each stay of a group in several (#914, D413); for one stay it is `stay` */ nights?: ExtraNight[], swap?: Priced, count?: Count, nightCount?: Count, /** The other stops of the last day it takes along (#1008, D463) */ also?: AlsoMoved[], /** …and whose the first one is */ stopSupplierId?: string }
interface ExtraNight { lineId: string, label: string, supplierId: string, price: Priced, count: Count | null }
/** Another stop of the trip's last day that moves in the same change (#1008, D463): the same days, its own time and price; `wasPesewas` comes off, as the first stop's does */
interface AlsoMoved { lineId: string, product: string, label: string, supplierId: string, time: string, price: Priced, wasPesewas: number, count: Count | null }
type Offered = { stop?: Priced, nights?: ExtraNight[], swap?: Priced, also?: AlsoMoved[] }
const alsoIn = (c: Pick<ChangeRow, 'priced'>): AlsoMoved[] => (c.priced as PricedChange).also ?? []
/** Every stop a change moves, by its line, the one it was asked for first */
const stopsIn = (c: Pick<ChangeRow, 'priced' | 'lineId'>): string[] => [c.lineId, ...alsoIn(c).map(a => a.lineId)]

/** The one more nights a change adds, each by its stay's own line; one asked before #914 has its single stay */
const nightsIn = (c: Pick<ChangeRow, 'priced' | 'stayLineId' | 'extraNight'>): Array<Pick<ExtraNight, 'lineId' | 'price'>> => {
  const pr = c.priced as PricedChange
  if (!c.extraNight) return []
  return pr.nights ?? (pr.stay && c.stayLineId ? [{ lineId: c.stayLineId, price: pr.stay }] : [])
}

const rooms = (n: number) => n === 1 ? '1 room' : `${n} rooms`

/** The number a moved stop now takes, and the one it was booked with, in words; null when they are the same */
const countOf = (l: LineRow, p: Priced) => l.units != null && p.units != null && p.units !== l.units ? { from: l.unitLabel || String(l.units), to: p.unitLabel || String(p.units) } : null

/** How many places a line takes: its converted holds, else its units, else 1 */
async function lineQuantity(db: Db | Tx, lineId: string, units: number | null): Promise<number> {
  const [r] = (await db.execute(sql`select coalesce(max(quantity), 0)::int as q from hold where booking_line_id = ${lineId}::uuid and status = 'converted'`)).rows as Array<{ q: number }>
  return r?.q || units || 1
}

/** What's paid in for the trip, less refunds sent or on their way; in-stay orders are paid and refunded by themselves (D310) */
async function netPaid(db: Db | Tx, bookingId: string) {
  const [pays, refs] = await Promise.all([
    db.select().from(payment).where(eq(payment.bookingId, bookingId)),
    db.select().from(paymentRefund).where(eq(paymentRefund.bookingId, bookingId))
  ])
  const trip = tripMoney(pays, refs)
  const m = bookingMoney(trip.payments, trip.refunds)
  return Math.max(0, m.netPesewas - m.refundPendingPesewas)
}

/** Orders from the flat on a company's credit (D336): in the booking's total, and not in `in_stay_pesewas` */
async function creditOrders(db: Db | Tx, b: BookingRow): Promise<number> {
  if (!b.onCreditAt) return 0
  const [r] = (await db.execute(sql`select coalesce(sum(i.amount_pesewas), 0)::int as n from stay_order_item i join stay_order o on o.id = i.order_id where o.booking_id = ${b.id}::uuid and o.on_credit and o.status = 'paid' and i.status <> 'cant'`)).rows as Array<{ n: number }>
  return Number(r!.n)
}

async function orgNames(ids: string[]) {
  if (!ids.length) return new Map<string, string>()
  const rows = await getAdminDB().select({ id: organization.id, name: organization.name }).from(organization).where(inArray(organization.id, [...new Set(ids)]))
  return new Map(rows.map(r => [r.id, r.name]))
}

export interface NextDayOffer { toDate: string, toTime: string, toDay: number, extraNight: boolean, stayLabel: string | null, severalStays: boolean, rainMm: number | null, windKmh: number | null, addedPesewas: number, refundPesewas: number, differencePesewas: number, /** When the group pays by parts (#642): the organiser's own */ yourPartPesewas: number | null, /** The stop, or the stay's one more night, now takes another number than was booked (#828, D359) */ count: Count | null, nightCount: Count | null, suppliers: string[], together: TogetherOffer | null }
/** This stop and the others of the last day the weather hits, moved in one change with the one more night (#1008, D463) */
export interface TogetherOffer { stops: Array<{ product: string, label: string, toTime: string, count: Count | null }>, addedPesewas: number, refundPesewas: number, differencePesewas: number, yourPartPesewas: number | null, suppliers: string[] }
export interface SwapOffer { product: string, label: string, toTime: string, pricePesewas: number, refundPesewas: number, differencePesewas: number, yourPartPesewas: number | null, supplier: string }
export interface ChangeOffers { why: string | null, /** A booking paid in shares (#642, D288): who pays what is more; null for any other */ shares: 'organiser' | 'everyone' | null, nextDay: NextDayOffer | null, swaps: SwapOffer[], nextDayWhy: string | null, /** Another stop's change is adding the night this one needs too (#901, D397): or nothing can be offered without a person (#1334). Said on the guest's card */ nextDayWaits: boolean }

interface Loaded { b: BookingRow, l: LineRow, outdoors: boolean, lat: number | null, lng: number | null, minutes: number | null, rain: number | null, wind: number | null, kind: string | null }

async function loadStop(db: Db | Tx, bookingId: string, stop: { product: string, day: number }): Promise<Loaded> {
  const [b] = await db.select().from(booking).where(eq(booking.id, bookingId)).limit(1)
  if (!b) throw new BookingError(404, 'Booking not found')
  const [l] = await db.select().from(bookingLine).where(and(eq(bookingLine.bookingId, b.id), eq(bookingLine.productSlug, stop.product), eq(bookingLine.day, stop.day), isNull(bookingLine.stayOrderId))).limit(1)
  if (!l || l.status === 'cancelled' || l.status === 'declined' || !l.productId) throw new BookingError(404, 'That stop isn\'t on this booking.')
  const [p] = await db.select({ outdoors: product.outdoors, lat: product.lat, lng: product.lng, minutes: product.durationMinutes, rain: product.weatherRainMm, wind: product.weatherWindKmh, kind: product.kind }).from(product).where(eq(product.id, l.productId)).limit(1)
  return { b, l, outdoors: !!p?.outdoors, lat: p?.lat == null ? null : Number(p.lat), lng: p?.lng == null ? null : Number(p.lng), minutes: p?.minutes ?? null, rain: p?.rain == null ? null : Number(p.rain), wind: p?.wind ?? null, kind: p?.kind ?? null }
}

/** Whether the stop can be changed now, in the guest's words (null: it can) */
async function whyNot(db: Db | Tx, s: Loaded, now: Date, rules: WeatherRules): Promise<string | null> {
  const open = await openChangeOf(db, s.l.id)
  return cantChange({
    status: s.b.status,
    holdLive: s.b.status === 'awaiting_payment' && !!s.b.holdExpiresAt && s.b.holdExpiresAt.getTime() > now.getTime(),
    split: !!s.b.split,
    sharesOn: rules.shares !== 'off',
    onDate: s.l.onDate,
    today: today(now),
    outdoors: s.outdoors,
    over: !!s.l.weather?.over,
    openChange: open,
    moveWaiting: !!s.l.moveAskedAt && !s.l.moveAnswer
  })
}

/** Whether a change still open moves this stop, asked for it or taking it along (#1008) */
const openChangeOf = async (db: Db | Tx, lineId: string): Promise<boolean> =>
  (await db.execute(sql`select 1 from weather_change c where ${changeCovers(sql`${lineId}::uuid`)} and c.status in ('asked', 'held') limit 1`)).rows.length > 0

/** The stop, or stops, whose open change is adding one more night to this trip; null when none is (#901, D397) */
async function addingNight(db: Db | Tx, bookingId: string): Promise<{ lineId: string, label: string } | null> {
  const [c] = await db.select({ lineId: bookingLine.id, label: bookingLine.label, priced: weatherChange.priced }).from(weatherChange).innerJoin(bookingLine, eq(bookingLine.id, weatherChange.lineId))
    .where(and(eq(weatherChange.bookingId, bookingId), eq(weatherChange.extraNight, true), inArray(weatherChange.status, [...CHANGE_OPEN]))).limit(1)
  return c ? { lineId: c.lineId, label: names([c.label, ...alsoIn(c).map(a => a.label)]) } : null
}

/**
 * Whether the trip already has the night this change would add (#901, D397):
 * another stop's change applied since it was asked, as one paid in time and
 * verified late can. It never adds a second: the trip would end a day after
 * the stop, with a night nobody holds.
 */
const nightAlreadyAdded = (c: Pick<ChangeRow, 'extraNight' | 'toDay'>, b: Pick<BookingRow, 'nights'>) => c.extraNight && (b.nights ?? 0) >= c.toDay

/**
 * The other stops' open changes that would add the same night, once one has
 * added it (#901, D397): each ends, its places go back and any part paid is
 * refunded (`refundEndedParts()`), so nobody is asked or charged for a change
 * that can't happen. The stop can then ask to move inside the longer trip.
 */
async function endOthersAddingNight(tx: Tx, c: ChangeRow, now: Date) {
  for (const o of await othersAddingNight(tx, c)) {
    await releaseHolds(tx, o.id)
    await tx.update(weatherChange).set({ status: 'ended', endedReason: 'full', endedAt: now, events: addEvent(event('ended', { why: 'night_added' })) }).where(eq(weatherChange.id, o.id))
  }
}

const othersAddingNight = (tx: Tx, c: ChangeRow) => tx.select({ id: weatherChange.id }).from(weatherChange)
  .where(and(eq(weatherChange.bookingId, c.bookingId), ne(weatherChange.id, c.id), eq(weatherChange.extraNight, true), inArray(weatherChange.status, [...CHANGE_OPEN])))

/**
 * The stays a last-day move extends (#914, D413): every one the group sleeps in
 * on the trip's last night (`staysOnLastNight()`), with those of the group it is for.
 */
async function staysOf(db: Db | Tx, b: BookingRow): Promise<Array<{ line: LineRow, share: number | null }>> {
  const lines = (await db.select().from(bookingLine).where(and(eq(bookingLine.bookingId, b.id), eq(bookingLine.priceBasis, 'night'), isNull(bookingLine.stayOrderId))).orderBy(asc(bookingLine.sortOrder), asc(bookingLine.day)))
    .filter(l => l.status !== 'cancelled' && l.status !== 'declined' && l.productId)
  const few = groupShares(lines, b.guests)
  return staysOnLastNight(lines, b.nights ?? 0).map(line => ({ line, share: few.get(line.productSlug) ?? null }))
}

/** A choice left out because the organiser's place leaves no room for it (#1334): a person has to arrange it. In the guest's words, with nothing in them about our margin */
const ASK_A_PERSON = 'There are other ways to keep this stop dry, but I can\'t change this trip\'s price by that much on my own. Ask us, and we\'ll arrange it.'

/** What a choice would do to the organiser's place on a shared plan (#1334, D493): one that would leave the trip under what is owed, or take back what the plan promised, isn't offered */
async function leavesRoom(db: Db | Tx, s: Loaded, o: { stops: Array<{ lineId: string, price: Priced }>, added: Priced[], swapRefundPesewas?: number, differencePesewas: number }): Promise<boolean> {
  const change: TripChange = {
    // A moved stop keeps its partner's rate, as `applyChange()` saves it
    lines: new Map(o.stops.map(x => [x.lineId, { units: x.price.units, amountPesewas: x.price.amountPesewas }])),
    added: o.added.map(p => ({ amountPesewas: p.amountPesewas, units: p.units, unitNetPesewas: p.unitNetPesewas, netPesewas: null, supplierOrganizationId: p.supplierId, productId: p.productId })),
    ...(o.swapRefundPesewas == null ? {} : { swapped: { lineId: s.l.id, refundPesewas: o.swapRefundPesewas } }),
    totalPesewas: Math.max(100, (tripTotal(s.b) ?? 0) + o.differencePesewas)
  }
  return !await rewardAfter(db, s.b, change)
}

/**
 * The two kinds of choice for a weather-hit stop, each priced by the server
 * (D261). The next day: the same departure the day after, under the lines
 * with room (and on a last day, the stay's next night free). Swaps: up to
 * three published indoor stops of the same host, of a kind a planner offers
 * there, with room at the stop's time that day, closest in price first.
 * Nothing is held or changed here.
 */
export async function changeOffers(bookingId: string, stop: { product: string, day: number }, now = new Date()): Promise<ChangeOffers & { loaded: Loaded, rules: WeatherRules, priced: Map<string, Offered> }> {
  const db = getAdminDB()
  const s = await loadStop(db, bookingId, stop)
  const priced = new Map<string, Offered>()
  // System → Weather (D268): the rules of the moment; a change asked now keeps them
  const rules = await rulesNow(WEATHER_RULES)
  const why = await whyNot(db, s, now, rules)
  const shares = s.b.split && rules.shares !== 'off' ? rules.shares : null
  if (why) return { why, shares, nextDay: null, swaps: [], nextDayWhy: null, nextDayWaits: false, loaded: s, rules, priced }
  const { b, l } = s
  const time = hhmm(l.startTime)
  const total = tripTotal(b) ?? 0
  const paid = await netPaid(db, b.id)
  const partOf = shares === 'everyone' ? await organisersPart(db, b.id) : () => null

  // The next day
  let nextDay: NextDayOffer | null = null
  let nextDayWhy: string | null = null
  const moves = await movesOf(db, l.id)
  const stays = await staysOf(db, b)
  const nd = nextDayOf({ day: l.day, nights: b.nights, hasStay: stays.length > 0, moves, maxMoves: rules.nextDayMoves })
  // One more night is added once (#901, D397): while another stop's change is adding it, this one waits, then moves inside the longer trip
  const adding = nd?.kind === 'extend' ? await addingNight(db, b.id) : null
  let waits = false
  let leftOut = false
  if (!nd) {
    nextDayWhy = rules.nextDayMoves === 0
      ? 'Moving to the next day isn\'t offered here. Ask us if you\'d like to change the date.'
      : moves >= rules.nextDayMoves
        ? (moves === 1 ? 'It has moved once already.' : `It has moved ${moves} times already.`)
        : 'A day trip can\'t move to the next day here. Ask us to change the date.'
  }
  else {
    const toDate = addDaysIso(l.onDate, 1)
    const { why: cant, newStop, weather } = await onNextDay(db, s, toDate)
    if (cant || !weather) nextDayWhy = cant
    else if (adding) {
      nextDayWhy = nightAskedWhy(adding.label)
      waits = true
    }
    else {
      const nights: ExtraNight[] = []
      let without: LineRow | null = null
      const nightDate = addDaysIso(b.onDate, b.nights ?? 0)
      if (nd.kind === 'extend') {
        // Every stay the group is in, or nobody gets it: a night at one of two flats leaves the others without a bed (#914, D413)
        const taken: Array<{ slotId: string, quantity: number }> = []
        for (const { line, share } of stays) {
          const night = await priceStop(b, line.productSlug, nightDate, share, 1)
          if (night) await ensureSlots(line.productId!, nightDate)
          const room = night ? await nightSlot(db, line.productId!, nightDate) : null
          if (night && room) taken.push({ slotId: room, quantity: night.places })
          // Looked at together, since two flats can be parts of one house (#274)
          if (!night || !room || !await placesFit(db, taken)) {
            without = line
            break
          }
          const had = await lineQuantity(db, line.id, null)
          nights.push({ lineId: line.id, label: line.label, supplierId: line.supplierOrganizationId ?? b.organizationId, price: night, count: night.places !== had ? { from: rooms(had), to: rooms(night.places) } : null })
        }
      }
      if (!newStop) nextDayWhy = 'It can\'t be priced for the next day.'
      else if (without) nextDayWhy = `${stays.length > 1 ? without.label : 'The stay'} has no room for one more night.`
      else {
        const added = newStop.amountPesewas + nights.reduce((n, x) => n + x.price.amountPesewas, 0)
        // The old day's price comes off in full: it's the same stop, a day later
        const refund = l.amountPesewas ?? 0
        const money = changeMoney({ totalBeforePesewas: total, addedPesewas: added, refundPesewas: refund, netPaidPesewas: paid })
        const supplierIds = [l.supplierOrganizationId ?? b.organizationId, ...nights.map(x => x.supplierId)]
        const n = await orgNames(supplierIds)
        // The other stops of the last day the weather hits, with the same one more night (#1008, D463)
        let also = nd.kind === 'extend' ? await alsoMoving(db, s, toDate, now, rules) : []
        const fits = (list: AlsoMoved[], differencePesewas: number) => leavesRoom(db, s, { stops: [{ lineId: l.id, price: newStop }, ...list], added: nights.map(x => x.price), differencePesewas })
        const allAdded = added + also.reduce((n, a) => n + a.price.amountPesewas, 0)
        const allRefund = refund + also.reduce((n, a) => n + a.wasPesewas, 0)
        const allMoney = changeMoney({ totalBeforePesewas: total, addedPesewas: allAdded, refundPesewas: allRefund, netPaidPesewas: paid })
        if (also.length && !await fits(also, allMoney.differencePesewas)) also = []
        const alsoNames = await orgNames(also.map(a => a.supplierId))
        const together: TogetherOffer | null = also.length
          ? { stops: also.map(a => ({ product: a.product, label: a.label, toTime: a.time, count: a.count })), addedPesewas: allAdded, refundPesewas: allRefund, differencePesewas: allMoney.differencePesewas, yourPartPesewas: partOf(allMoney.differencePesewas), suppliers: [...new Set([...supplierIds.map(id => n.get(id) ?? ''), ...also.map(a => alsoNames.get(a.supplierId) ?? '')])] }
          : null
        if (also.length) priced.set('together', { stop: newStop, nights, also })
        if (await fits([], money.differencePesewas)) {
          nextDay = { together, toDate, toTime: time, toDay: nd.toDay, extraNight: nd.kind === 'extend', stayLabel: nights.length ? names(nights.map(x => x.label)) : null, severalStays: nights.length > 1, rainMm: weather.rainMm, windKmh: weather.windKmh, addedPesewas: added, refundPesewas: refund, differencePesewas: money.differencePesewas, yourPartPesewas: partOf(money.differencePesewas), count: countOf(l, newStop), nightCount: nightCountOf(nights), suppliers: [...new Set(supplierIds.map(id => n.get(id) ?? ''))] }
          priced.set('next_day', { stop: newStop, nights })
        }
        else leftOut = true
      }
    }
  }

  // Swaps: the same host's published indoor stops of a kind a planner offers here, not already on the booking
  const swaps: SwapOffer[] = []
  const on = await db.select({ slug: bookingLine.productSlug }).from(bookingLine).where(eq(bookingLine.bookingId, b.id))
  // Swaps off (System → Weather: none offered) skips the search
  const candidates = rules.maxSwaps === 0
    ? []
    : await db.select({ id: product.id, slug: product.slug, name: product.name, supplierId: product.supplierOrganizationId }).from(product)
        .where(and(eq(product.organizationId, b.organizationId), and(eq(product.status, 'published'), ne(product.inStay, 'only')), eq(product.outdoors, false), inArray(product.kind, [...SWAP_KINDS])))
        .orderBy(asc(product.createdAt)).limit(60)
  const refund = swapRefund({ amountPesewas: l.amountPesewas, terms: l.refundTiers ?? null, policy: b.policy?.refundTiers ?? null, launchTerms: b.launchTerms ?? null, tripDate: b.onDate, today: today(now), totalPesewas: b.totalPesewas, discountPesewas: 0 }, rules)
  const seen = new Set(on.map(o => o.slug))
  const found: Array<{ slug: string, name: string, pricePesewas: number | null, room: boolean, supplierId: string, priced: Priced | null }> = []
  for (const c of candidates) {
    if (seen.has(c.slug)) continue
    seen.add(c.slug)
    // Full ones are left out before pricing; the rest need room for as many as the swap is priced for (#828, D359)
    const dep = (await departuresWithRoom(c.id, l.onDate, 1, NO_LINE)).find(d => d.time === time)
    if (!dep?.room) continue
    const p = await priceStop(b, c.slug, l.onDate, l.guests)
    if (p && dep.free < p.places) continue
    found.push({ slug: c.slug, name: p?.label ?? c.name, pricePesewas: p?.amountPesewas ?? null, room: true, supplierId: c.supplierId, priced: p })
  }
  const picked = pickSwaps(found, l.amountPesewas ?? 0, rules.maxSwaps)
  const sn = await orgNames(picked.map(p => p.supplierId))
  for (const p of picked) {
    const money = changeMoney({ totalBeforePesewas: total, addedPesewas: p.pricePesewas!, refundPesewas: refund, netPaidPesewas: paid })
    if (!await leavesRoom(db, s, { stops: [], added: [p.priced!], swapRefundPesewas: refund, differencePesewas: money.differencePesewas })) {
      leftOut = true
      continue
    }
    swaps.push({ product: p.slug, label: p.name, toTime: time, pricePesewas: p.pricePesewas!, refundPesewas: refund, differencePesewas: money.differencePesewas, yourPartPesewas: partOf(money.differencePesewas), supplier: sn.get(p.supplierId) ?? '' })
    priced.set(`swap:${p.slug}`, { swap: p.priced! })
  }
  // Nothing it can offer by itself (#1334): the guest is told to ask, where the card says what waits
  if (leftOut && !nextDay && !waits && !swaps.length) {
    nextDayWhy = ASK_A_PERSON
    waits = true
  }
  return { why: null, shares, nextDay, nextDayWhy, nextDayWaits: waits, swaps, loaded: s, rules, priced }
}

/** How many times a stop has moved to the next day, with its own change or another's (System → Weather caps it, D268) */
async function movesOf(db: Db | Tx, lineId: string): Promise<number> {
  const [r] = (await db.execute(sql`select count(*)::int as n from weather_change c where ${changeCovers(sql`${lineId}::uuid`)} and c.kind = 'next_day' and c.status = 'applied'`)).rows as Array<{ n: number }>
  return Number(r?.n ?? 0)
}

/** A stop on the next day at its own time: its price, and the forecast there; `why` it can't, in the guest's words (D261) */
async function onNextDay(db: Db | Tx, s: Loaded, toDate: string): Promise<{ why: string | null, newStop: Priced | null, weather: { rainMm: number | null, windKmh: number | null } | null }> {
  const { b, l } = s
  const time = hhmm(l.startTime)
  const newStop = await priceStop(b, l.productSlug, toDate, l.guests)
  // Room for as many as the new day is priced for (#828, D359); one it can't be priced for has none, or isn't open
  const booked = await lineQuantity(db, l.id, l.units)
  const dep = (await departuresWithRoom(l.productId!, toDate, newStop?.places ?? booked, NO_LINE)).find(d => d.time === time)
  let weather: { rainMm: number | null, windKmh: number | null } | null = null
  if (s.lat != null && s.lng != null) {
    const hours = await forecastHours(s.lat, s.lng).catch(() => [])
    const span = weatherHoursDuring(hours, toDate, time, s.minutes)
    if (span.length) weather = weatherWorst(span)
  }
  const why = !dep?.room
    ? (newStop && newStop.places > booked && dep?.free ? `${time} the next day hasn't room for ${newStop.unitLabel}, which it now takes.` : `${time} the next day is full.`)
    : !weather
        ? 'The forecast doesn\'t reach the next day yet.'
        : weatherCrosses(weather, { rainMm: s.rain, windKmh: s.wind }) ? 'The next day looks no better.' : null
  return { why, newStop, weather }
}

/**
 * The other stops of the trip's last day that could move with this one, in
 * one change with one more night (#1008, D463): each hit by the weather too,
 * with nothing asked for it and not kept by the guest, and with room, a price
 * and a dry forecast at its own time the next day. One that can't is left out.
 */
async function alsoMoving(db: Db | Tx, s: Loaded, toDate: string, now: Date, rules: WeatherRules): Promise<AlsoMoved[]> {
  const rows = await db.select({ slug: bookingLine.productSlug, day: bookingLine.day }).from(bookingLine)
    .where(and(eq(bookingLine.bookingId, s.b.id), ne(bookingLine.id, s.l.id), eq(bookingLine.day, s.l.day), isNull(bookingLine.stayOrderId), isNull(bookingLine.weatherKeptAt), sql`${bookingLine.status} not in ('cancelled', 'declined')`, sql`(${bookingLine.weather}->>'over')::boolean`)).orderBy(asc(bookingLine.sortOrder))
  const out: AlsoMoved[] = []
  for (const r of rows) {
    const other = await loadStop(db, s.b.id, { product: r.slug, day: r.day })
    if (other.l.id === s.l.id || out.some(a => a.lineId === other.l.id) || await whyNot(db, other, now, rules) || await movesOf(db, other.l.id) >= rules.nextDayMoves) continue
    const { why, newStop } = await onNextDay(db, other, toDate)
    if (why || !newStop) continue
    out.push({ lineId: other.l.id, product: other.l.productSlug, label: other.l.label, supplierId: other.l.supplierOrganizationId ?? s.b.organizationId, time: hhmm(other.l.startTime), price: newStop, wasPesewas: other.l.amountPesewas ?? 0, count: countOf(other.l, newStop) })
  }
  return out
}

/** What the organiser's own part of a dearer change would be, when each payer pays theirs (#642, D288); null for one that isn't dearer */
async function organisersPart(db: Db | Tx, bookingId: string) {
  const payers = await db.select().from(bookingPayer).where(eq(bookingPayer.bookingId, bookingId))
  const min = (await getSplitSettings()).minSharePesewas
  return (more: number) => more > 0 ? changeParts(payers, more, min).find(p => p.number === 1)?.payPesewas ?? 0 : null
}

/* ------------------------------------------------------------------ asking */

const event = (kind: WeatherChangeEvent['kind'], extra: Partial<WeatherChangeEvent> = {}): WeatherChangeEvent => ({ key: `${kind}${extra.supplier ? `:${extra.supplier}` : ''}`, kind, at: new Date().toISOString(), ...extra })
const addEvent = (e: WeatherChangeEvent) => sql`events || ${JSON.stringify([e])}::jsonb`

/**
 * The guest asks for a change (D261): the choice is priced again by the
 * server (never the request) and must still be on offer; every supplier whose
 * places change is asked. One change per stop at a time (the unique index
 * refuses a second), and one more night from one stop at a time (#901, D397);
 * nothing is held or charged yet.
 */
export async function askChange(bookingId: string, stop: { product: string, day: number }, choice: { kind: 'next_day', /** With these other stops of the last day, in one change (#1008): the ones the guest was shown, by product */ together?: string[] } | { kind: 'swap', product: string }, now = new Date()) {
  const offers = await changeOffers(bookingId, stop, now)
  if (offers.why) throw new BookingError(409, offers.why)
  const { b, l } = offers.loaded
  const paid = await netPaid(getAdminDB(), b.id)
  let row: typeof weatherChange.$inferInsert
  let alsoIds: string[] = []
  let alsoSlugs: string[] = []
  const roles: Array<{ organizationId: string, role: WeatherChangeSupplier['role'] }> = []
  if (choice.kind === 'next_day') {
    const o = offers.nextDay
    const p = offers.priced.get(choice.together ? 'together' : 'next_day')
    if (!o) throw new BookingError(409, offers.nextDayWhy ?? 'The next day isn\'t open for this stop any more.')
    const also = p?.also ?? []
    // Only the very stops they picked: one that filled up, or one the rain has reached since, makes it another change
    if (!p?.stop || (choice.together && (!o.together || also.map(a => a.product).sort().join() !== [...choice.together].sort().join()))) throw new BookingError(409, 'What can move together has just changed. Pick again.')
    alsoIds = also.map(a => a.lineId)
    alsoSlugs = [l.productSlug, ...also.map(a => a.product)]
    const { addedPesewas, refundPesewas } = choice.together ? o.together! : o
    const money = changeMoney({ totalBeforePesewas: tripTotal(b) ?? 0, addedPesewas, refundPesewas, netPaidPesewas: paid })
    // One ask a supplier, for all its stops (#1008)
    for (const id of new Set([l.supplierOrganizationId ?? b.organizationId, ...also.map(a => a.supplierId)])) roles.push({ organizationId: id, role: 'stop' })
    const nights = p.nights ?? []
    // One ask a supplier, for all its flats (#914)
    for (const id of new Set(nights.map(x => x.supplierId))) roles.push({ organizationId: id, role: 'stay' })
    row = {
      organizationId: b.organizationId, bookingId: b.id, lineId: l.id, kind: 'next_day', fromDate: l.onDate, fromTime: hhmm(l.startTime), toDate: o.toDate, toTime: o.toTime, toDay: o.toDay,
      extraNight: o.extraNight, stayLineId: nights[0]?.lineId ?? null, quantity: p.stop.places,
      addedPesewas, refundPesewas, differencePesewas: money.differencePesewas, totalBeforePesewas: tripTotal(b) ?? 0, totalAfterPesewas: money.totalAfterPesewas,
      priced: { stop: p.stop, ...(also.length ? { also, stopSupplierId: l.supplierOrganizationId ?? b.organizationId } : {}), ...(nights.length > 1 ? { nights } : nights[0] ? { stay: nights[0].price } : {}), ...(o.count ? { count: o.count } : {}), ...(o.nightCount ? { nightCount: o.nightCount } : {}) }, suppliers: []
    }
  }
  else {
    const o = offers.swaps.find(s => s.product === choice.product)
    const p = offers.priced.get(`swap:${choice.product}`)?.swap
    if (!o || !p) throw new BookingError(409, 'That swap isn\'t open any more. Pick another.')
    const money = changeMoney({ totalBeforePesewas: tripTotal(b) ?? 0, addedPesewas: o.pricePesewas, refundPesewas: o.refundPesewas, netPaidPesewas: paid })
    roles.push({ organizationId: p.supplierId ?? b.organizationId, role: 'swap' })
    row = {
      organizationId: b.organizationId, bookingId: b.id, lineId: l.id, kind: 'swap', fromDate: l.onDate, fromTime: hhmm(l.startTime), toDate: l.onDate, toTime: o.toTime, toDay: l.day,
      swapProductId: p.productId, swapProductSlug: choice.product, swapLabel: o.label, quantity: p.places,
      addedPesewas: o.pricePesewas, refundPesewas: o.refundPesewas, differencePesewas: money.differencePesewas, totalBeforePesewas: tripTotal(b) ?? 0, totalAfterPesewas: money.totalAfterPesewas,
      priced: { swap: p }, suppliers: []
    }
  }
  const n = await orgNames(roles.map(r => r.organizationId))
  row.suppliers = roles.map(r => ({ organizationId: r.organizationId, role: r.role, name: n.get(r.organizationId) ?? '', answer: null, answeredAt: null, by: null }))
  row.events = [event('asked')]
  row.askedAt = now
  // Forward only (D267, D268): the change keeps the rules it was asked under
  row.rules = offers.rules
  // Under the booking's lock, so two stops asked at the same moment can't each add the night (#901, D397)
  const made = await getAdminDB().transaction(async (tx) => {
    const [fresh] = (await tx.execute(sql`select nights from booking where id = ${b.id}::uuid for update`)).rows as Array<{ nights: number | null }>
    // The unique index knows only the stop a change was asked for, not those it takes along (#1008)
    if (await openChangeOf(tx, l.id)) throw new BookingError(409, 'A change is already asked for this stop. I\'ll show the answer here.')
    for (const id of alsoIds) if (await openChangeOf(tx, id)) throw new BookingError(409, 'A change is already asked for one of them. Pick again.')
    if (row.extraNight) {
      const adding = await addingNight(tx, b.id)
      // The same stop asked twice is the unique index's to refuse, in its own words
      if (adding && adding.lineId !== l.id) throw new BookingError(409, nightAskedWhy(adding.label))
      if ((fresh!.nights ?? 0) !== (b.nights ?? 0)) throw new BookingError(409, 'Your trip has just become a night longer. Pick again.')
    }
    return (await tx.insert(weatherChange).values(row).onConflictDoNothing().returning({ id: weatherChange.id }))[0]
  })
  if (!made) throw new BookingError(409, 'A change is already asked for this stop. I\'ll show the answer here.')
  await trace({ action: 'booking.weather_change_asked', subject: { type: 'booking', id: b.code }, facts: { kind: row.kind, product: l.productSlug, day: l.day, to: `${row.toDate} ${row.toTime}`, swap: row.swapProductSlug ?? undefined, extraNight: row.extraNight || undefined, ...(alsoIds.length ? { stops: alsoSlugs } : {}), differencePesewas: row.differencePesewas } })
  return { asked: true, id: made.id, kind: row.kind, differencePesewas: row.differencePesewas }
}

/* --------------------------------------------------------------- answering */

/**
 * A supplier's answer (D261), on their Home (`partnerId`: every role they
 * hold on this change) or recorded by the host's staff for one supplier
 * (`hostId` and `supplierId`, D229). Under the booking's lock, then the
 * change's. One no ends it; the last yes holds the places and, with nothing
 * to pay, applies the change.
 */
export async function answerChange(changeId: string, who: { partnerId: string } | { hostId: string, supplierId: string, bookingId: string }, answer: 'yes' | 'no', by: { userId?: string, /** The partner's tap in WhatsApp (#715) */ via?: 'whatsapp' }, now = new Date()) {
  const db = getAdminDB()
  const [found] = await db.select({ bookingId: weatherChange.bookingId, organizationId: weatherChange.organizationId, suppliers: weatherChange.suppliers }).from(weatherChange).where(eq(weatherChange.id, changeId)).limit(1)
  const supplierId = 'partnerId' in who ? who.partnerId : who.supplierId
  if (!found || ('hostId' in who && (found.organizationId !== who.hostId || found.bookingId !== who.bookingId)) || !found.suppliers.some(s => s.organizationId === supplierId)) throw new BookingError(404, 'Not one of your changes.')
  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`select id from booking where id = ${found.bookingId}::uuid for update`)
    const [c] = await tx.select().from(weatherChange).where(eq(weatherChange.id, changeId)).for('update')
    const [b] = await tx.select().from(booking).where(eq(booking.id, found.bookingId)).limit(1)
    if (!c || !b) throw new BookingError(404, 'Not one of your changes.')
    if (c.status !== 'asked') throw new BookingError(409, 'There is no change waiting for an answer here.')
    if (!['confirmed', 'balance_due', 'paid'].includes(b.status)) throw new BookingError(409, 'This booking isn\'t going ahead.')
    if (c.fromDate <= today(now) || c.toDate <= today(now)) throw new BookingError(409, 'partnerId' in who ? 'The day has started, so this can\'t be answered here. Call 82Brands.' : 'The day has started, so this can\'t be recorded. Change it with the guest.')
    const mine = c.suppliers.filter(s => s.organizationId === supplierId)
    if (mine.every(s => s.answer)) throw new BookingError(409, 'You have already answered this one.')
    const suppliers = c.suppliers.map(s => s.organizationId === supplierId && !s.answer ? { ...s, answer, answeredAt: now.toISOString(), by: ('partnerId' in who ? 'partner' : 'staff') as WeatherChangeSupplier['by'] } : s)
    const name = mine[0]!.name
    const state = answersState(suppliers)
    await tx.update(weatherChange).set({ suppliers, answeredAt: now }).where(eq(weatherChange.id, c.id))
    if (state === 'declined') {
      await tx.update(weatherChange).set({ status: 'declined', endedAt: now, events: addEvent(event('declined', { supplier: name, answer: 'no' })) }).where(eq(weatherChange.id, c.id))
      return { code: b.code, status: 'declined' as const }
    }
    if (state === 'waiting') {
      await tx.update(weatherChange).set({ events: addEvent(event('answer', { supplier: name, answer: 'yes' })) }).where(eq(weatherChange.id, c.id))
      return { code: b.code, status: 'asked' as const }
    }
    return { code: b.code, status: await holdChange(tx, b, { ...c, suppliers }, now) }
  })
  await trace({ action: `booking.weather_change_${answer === 'yes' ? 'accepted' : 'declined'}`, userId: by.userId, subject: { type: 'booking', id: result.code }, facts: { change: changeId, by: 'partnerId' in who ? 'partner' : 'staff', status: result.status, ...(by.via ? { through: by.via } : {}) } })
  return result
}

/**
 * The slots a change takes: the new departure (or the swap's), and on a last
 * day the stay's next night; each with the line its hold hangs from, and as
 * many places as it was priced for (#828, D359). A change asked before that
 * was kept goes by its priced units, which are the same number: a departure's
 * always are, and one night's are its rooms.
 */
function changeNeeds(c: ChangeRow, b: BookingRow) {
  const pr = c.priced as PricedChange
  // `time` null: a stay's night, on whichever slot it has (its check-in time is the stay's own, #274)
  const needs: Array<{ productId: string, date: string, time: string | null, quantity: number, lineId: string }> = []
  const places = (p: Priced) => p.places ?? p.units ?? c.quantity
  if (c.kind === 'next_day') {
    needs.push({ productId: pr.stop!.productId, date: c.toDate, time: c.toTime, quantity: places(pr.stop!), lineId: c.lineId })
    for (const a of alsoIn(c)) needs.push({ productId: a.price.productId, date: c.toDate, time: a.time, quantity: places(a.price), lineId: a.lineId })
    for (const n of nightsIn(c)) needs.push({ productId: n.price.productId, date: addDaysIso(b.onDate, b.nights ?? 0), time: null, quantity: places(n.price), lineId: n.lineId })
  }
  else needs.push({ productId: c.swapProductId!, date: c.toDate, time: c.toTime, quantity: places(pr.swap!), lineId: c.lineId })
  return needs
}

/** A change's places that are still held go back */
async function releaseHolds(tx: Tx, changeId: string) {
  const holds = (await tx.execute(sql`select id, slot_id, quantity from hold where weather_change_id = ${changeId}::uuid and status = 'active' order by slot_id`)).rows as Array<{ id: string, slot_id: string, quantity: number }>
  for (const h of holds) {
    await tx.execute(sql`update slot set held = greatest(0, held - ${h.quantity}), updated_at = now() where id = ${h.slot_id}::uuid`)
    await tx.execute(sql`update hold set status = 'released', updated_at = now() where id = ${h.id}::uuid`)
  }
}

/**
 * On the last yes (D261): the money is worked out again for today (a swap's
 * refund is the dropped stop's terms on the day of the yes), the new places
 * are held under the booking's lock (refused if they filled meanwhile), and
 * the change either waits for the guest's payment until the deadline or, with
 * nothing to pay, applies at once.
 */
async function holdChange(tx: Tx, b: BookingRow, c: ChangeRow, now: Date): Promise<'held' | 'applied' | 'ended'> {
  const end = async (reason: 'full' | 'day_started', why?: 'night_added') => {
    // Any places this just held go back
    await releaseHolds(tx, c.id)
    await tx.update(weatherChange).set({ status: 'ended', endedReason: reason, endedAt: now, events: addEvent(event('ended', why ? { why } : {})) }).where(eq(weatherChange.id, c.id))
    return 'ended' as const
  }
  if (nightAlreadyAdded(c, b)) return end('full', 'night_added')
  const [l] = await tx.select().from(bookingLine).where(eq(bookingLine.id, c.lineId)).limit(1)
  // The rules it was asked under (D268); a change asked before them has the defaults, which were the code's values
  const rules = rulesAsMade(WEATHER_RULES, c.rules)
  const refund = c.kind === 'swap'
    ? swapRefund({ amountPesewas: l!.amountPesewas, terms: l!.refundTiers ?? null, policy: b.policy?.refundTiers ?? null, launchTerms: b.launchTerms ?? null, tripDate: b.onDate, today: today(now), totalPesewas: b.totalPesewas, discountPesewas: 0 }, rules)
    : c.refundPesewas
  const money = changeMoney({ totalBeforePesewas: tripTotal(b) ?? 0, addedPesewas: c.addedPesewas, refundPesewas: refund, netPaidPesewas: await netPaid(tx, b.id) })
  // The earliest of its stops' (#1008): none may be waited for past its own
  const until = earliestDeadline(now, c.toDate, c.fromDate, [{ from: c.fromTime, to: c.toTime }, ...alsoIn(c).map(a => ({ from: a.time, to: a.time }))], rules)
  if (!until) return end('day_started')
  // Asked before #914 for the first of several stays: the others would have no bed, so it ends and can be asked again
  if (c.extraNight && !(c.priced as PricedChange).nights && (await staysOf(tx, b)).length > 1) return end('full')
  const needs = changeNeeds(c, b)
  for (const n of needs) await ensureSlots(n.productId, n.date, tx)
  const slotIds: string[] = []
  for (const n of needs) {
    const [s] = n.time == null
      ? [{ id: await nightSlot(tx, n.productId, n.date) }]
      : (await tx.execute(sql`select id from slot where product_id = ${n.productId}::uuid and on_date = ${n.date}::date and start_time = ${n.time} limit 1`)).rows as Array<{ id: string | null }>
    if (!s?.id) return end('full')
    slotIds.push(s.id)
  }
  await lockSlotsAndKin(tx, slotIds)
  if (!await placesFit(tx, needs.map((n, i) => ({ slotId: slotIds[i]!, quantity: n.quantity })))) return end('full')
  const expires = money.payPesewas > 0 ? until : new Date(now.getTime() + 10 * 60_000)
  for (const [i, n] of needs.entries()) {
    await tx.insert(hold).values({ organizationId: b.organizationId, bookingId: b.id, bookingLineId: n.lineId, slotId: slotIds[i]!, quantity: n.quantity, expiresAt: expires, status: 'active', weatherChangeId: c.id })
    await tx.execute(sql`update slot set held = held + ${n.quantity}, updated_at = now() where id = ${slotIds[i]!}::uuid`)
  }
  await tx.update(weatherChange).set({ refundPesewas: refund, differencePesewas: money.differencePesewas, totalAfterPesewas: money.totalAfterPesewas, payPesewas: money.payPesewas, backPesewas: money.backPesewas, holdUntil: money.payPesewas > 0 ? until : null }).where(eq(weatherChange.id, c.id))
  if (money.payPesewas > 0) {
    // Paid in shares, each paying their part (#642, D288): fixed now, by the shares as they stand and the rules it was asked under
    const parts: WeatherChangePart[] | null = b.split && rules.shares === 'everyone'
      ? changeParts(await tx.select().from(bookingPayer).where(eq(bookingPayer.bookingId, b.id)), money.payPesewas, (await getSplitSettings()).minSharePesewas).map(p => ({ ...p, paymentId: null }))
      : null
    await tx.update(weatherChange).set({ status: 'held', parts, events: addEvent(event('held')) }).where(eq(weatherChange.id, c.id))
    return 'held'
  }
  const [fresh] = await tx.select().from(weatherChange).where(eq(weatherChange.id, c.id)).limit(1)
  return await applyChange(tx, b, fresh!, now) ? 'applied' : end('full')
}

/* ---------------------------------------------------------------- applying */

/**
 * Applies a change under the booking's lock (D261): the change's held places
 * become booked (a hold that ran out needs the place still free); the old
 * stop's places go back; the stop moves a day, or is cancelled as swapped and
 * the new stop added; on a last day the stay gets one more night as its own
 * line, and the trip ends a day later. Totals, deposit and balance follow;
 * each partner's line keeps its rate (a moved stop), or takes today's (a new
 * night or stop). False, with nothing changed, when a place has gone or
 * another stop's change has added this one's night already (#901, D397).
 */
async function applyChange(tx: Tx, b: BookingRow, c: ChangeRow, now: Date, opts: { paymentId?: string } = {}): Promise<boolean> {
  if (nightAlreadyAdded(c, b)) return false
  const holds = (await tx.execute(sql`select id, slot_id, quantity, status, booking_line_id, (status = 'active' and expires_at > now()) as live from hold where weather_change_id = ${c.id}::uuid and status in ('active', 'expired', 'released')`)).rows as Array<{ id: string, slot_id: string, quantity: number, status: string, booking_line_id: string, live: boolean }>
  if (!holds.length) return false
  const [l] = await tx.select().from(bookingLine).where(eq(bookingLine.id, c.lineId)).limit(1)
  // Every stop it moves or swaps is still where it was asked from: paid in time but verified late, one may have been swapped or moved since (#1008)
  if (await tx.$count(bookingLine, and(inArray(bookingLine.id, stopsIn(c)), eq(bookingLine.onDate, c.fromDate), sql`${bookingLine.status} not in ('cancelled', 'declined')`)) !== stopsIn(c).length) return false
  const old = (await tx.execute(sql`select id, slot_id, quantity from hold where booking_line_id in (${sql.join(stopsIn(c).map(id => sql`${id}::uuid`), sql`, `)}) and status = 'converted'`)).rows as Array<{ id: string, slot_id: string, quantity: number }>
  // With the places of the changes this one ends (#901), so every slot is locked in one order
  const others = c.extraNight ? (await othersAddingNight(tx, c)).map(o => o.id) : []
  const theirs = others.length ? await tx.select({ slotId: hold.slotId }).from(hold).where(and(inArray(hold.weatherChangeId, others), eq(hold.status, 'active'))) : []
  const ids = [...new Set([...holds.map(h => h.slot_id), ...old.map(h => h.slot_id), ...theirs.map(h => h.slotId)])].sort()
  await lockSlotsAndKin(tx, ids)
  // A hold that ran out (a payment verified after the deadline but made before it) needs its place still free
  if (!await placesFit(tx, holds.filter(h => !h.live).map(h => ({ slotId: h.slot_id, quantity: h.quantity })))) return false
  for (const h of holds) {
    await tx.execute(sql`update slot set booked = booked + ${h.quantity}, held = greatest(0, held - ${h.status === 'active' ? h.quantity : 0}), updated_at = now() where id = ${h.slot_id}::uuid`)
    await tx.execute(sql`update hold set status = 'converted', updated_at = now() where id = ${h.id}::uuid`)
  }
  for (const h of old) {
    await tx.execute(sql`update slot set booked = greatest(0, booked - ${h.quantity}), updated_at = now() where id = ${h.slot_id}::uuid`)
    await tx.update(hold).set({ status: 'released' }).where(eq(hold.id, h.id))
  }
  const pr = c.priced as PricedChange
  const rateToday = async (slug: string | null | undefined, date: string, stored: Priced, share: number | null, nights?: number) => {
    const fresh = slug ? await priceStop(b, slug, date, share, nights) : null
    return fresh ? { unitNetPesewas: fresh.unitNetPesewas, partnerTerms: fresh.partnerTerms } : { unitNetPesewas: stored.unitNetPesewas, partnerTerms: stored.partnerTerms }
  }
  const clearWeather = { weather: null, weatherTold: null, weatherKeptAt: null, moveTo: null, moveAskedAt: null, moveNotifiedAt: null, moveAnswer: null, moveAnsweredAt: null, moveAnswerTold: null }
  let nights = b.nights
  if (c.kind === 'next_day') {
    // The moved stop keeps its partner's rate (D145, D261); its guest price is the engine's for the new day
    for (const m of [{ lineId: c.lineId, time: c.toTime, price: pr.stop! }, ...alsoIn(c)]) {
      await tx.update(bookingLine).set({ day: c.toDay, onDate: c.toDate, startTime: m.time, units: m.price.units, unitLabel: m.price.unitLabel || null, unitPricePesewas: m.price.unitPricePesewas, amountPesewas: m.price.amountPesewas, ...clearWeather }).where(eq(bookingLine.id, m.lineId))
    }
    const nightDate = addDaysIso(b.onDate, b.nights ?? 0)
    // Each stay's own line, for the same few (#914, D413)
    for (const { lineId, price } of nightsIn(c)) {
      const [stay] = await tx.select().from(bookingLine).where(eq(bookingLine.id, lineId)).limit(1)
      const rate = await rateToday(stay!.productSlug, nightDate, price, price.share ?? null, 1)
      const [night] = await tx.insert(bookingLine).values({
        organizationId: b.organizationId, bookingId: b.id, productId: price.productId, supplierOrganizationId: stay!.supplierOrganizationId, productSlug: stay!.productSlug,
        label: `${stay!.label} · one more night`, guests: stay!.guests, priceBasis: stay!.priceBasis, bookingMode: stay!.bookingMode, sortOrder: stay!.sortOrder, day: b.nights ?? 0, onDate: nightDate, startTime: '',
        units: price.units, unitLabel: price.unitLabel, unitPricePesewas: price.unitPricePesewas, amountPesewas: price.amountPesewas, nightRates: price.nightRates ?? null, status: 'accepted',
        refundTiers: price.ownTerms, ...rate
      }).returning({ id: bookingLine.id })
      await tx.execute(sql`update hold set booking_line_id = ${night!.id}::uuid where weather_change_id = ${c.id}::uuid and booking_line_id = ${lineId}::uuid`)
      nights = (b.nights ?? 0) + 1
    }
  }
  else {
    await tx.update(bookingLine).set({ status: 'cancelled', swappedAt: now }).where(eq(bookingLine.id, c.lineId))
    const sw = pr.swap!
    const rate = await rateToday(c.swapProductSlug, c.toDate, sw, l!.guests)
    const [line] = await tx.insert(bookingLine).values({
      organizationId: b.organizationId, bookingId: b.id, productId: sw.productId, supplierOrganizationId: sw.supplierId, productSlug: c.swapProductSlug!, label: c.swapLabel!, guests: l!.guests, priceBasis: sw.priceBasis,
      bookingMode: sw.bookingMode, sortOrder: l!.sortOrder, day: c.toDay, onDate: c.toDate, startTime: c.toTime,
      units: sw.units, unitLabel: sw.unitLabel, unitPricePesewas: sw.unitPricePesewas, amountPesewas: sw.amountPesewas,
      // The swap's partner already said yes
      status: 'accepted', asked: true, answeredAt: now, refundTiers: sw.ownTerms, ...rate
    }).returning({ id: bookingLine.id })
    await tx.execute(sql`update hold set booking_line_id = ${line!.id}::uuid where weather_change_id = ${c.id}::uuid`)
  }
  // Every part is in (#642, D288): the payments that waited are the booking's now
  const partPayments = [...new Set((c.parts ?? []).map(p => p.paymentId).filter((id): id is string => !!id))]
  if (partPayments.length) await tx.update(payment).set({ refundHeldAt: null }).where(inArray(payment.id, partPayments))
  // The money: the new total, its deposit and balance from the booking's own policy, and whether it's paid
  // From the booking as it is now, under its lock: another stop's change may have applied since this one was held
  const paid = await netPaid(tx, b.id)
  // The trip itself never drops below a cedi; its in-stay orders, paid by themselves, come on top (#846, D360)
  const orders = b.inStayPesewas + await creditOrders(tx, b)
  const total = orders + Math.max(100, (b.totalPesewas ?? 0) - orders + c.differencePesewas)
  // What the trip is owed: a company's orders on credit are on its bill, those the guest paid for aren't
  const tripAfter = total - b.inStayPesewas
  const shares = b.split ? await moveShares(tx, b, c, total) : null
  const owedBack = shares ? shares.backs.reduce((n, x) => n + x.amountPesewas, 0) : c.differencePesewas < 0 ? Math.min(-c.differencePesewas, Math.max(0, paid - tripAfter)) : 0
  const split = splitPayment(tripAfter, { date: b.onDate, depositPercent: b.policy?.depositPercent ?? 100, balanceDaysBefore: b.policy?.balanceDaysBefore ?? null, today: today(now) })
  const status = statusAfterChange({ status: b.status, sharesIn: shares ? shares.paidInFull : null, paidPesewas: (await leftFor(tx, b)).towardPesewas - b.inStayPesewas, owedBackPesewas: owedBack, totalPesewas: total, inStayPesewas: b.inStayPesewas }) as typeof b.status
  await tx.update(booking).set({ totalPesewas: total, depositPesewas: split.depositPesewas, balancePesewas: split.balancePesewas, balanceDueDate: split.balanceDueDate, nights, status }).where(eq(booking.id, b.id))
  await refreshBookingTaxes(tx, b.id)
  await tx.update(weatherChange).set({ status: 'applied', appliedAt: now, endedReason: null, totalAfterPesewas: tripAfter, backPesewas: owedBack, backs: shares?.backs ?? null, appliedPaymentId: opts.paymentId ?? null, events: addEvent(event('applied')) }).where(eq(weatherChange.id, c.id))
  if (c.extraNight) await endOthersAddingNight(tx, c, now)
  await groupLooksAgain(tx, b.id)
  return true
}

/**
 * The shares of a booking paid in shares once a change applies (#642, D288):
 * whoever paid what is more has that much more share, or every share shrinks
 * and each payer is owed what they paid above theirs, spread over their own
 * payments newest first (D179). The shares add up to the trip's new total:
 * in-stay orders are paid, kept and refunded by themselves (D310), so their
 * money and their part of `newTotal` are no part of a share (#776).
 */
async function moveShares(tx: Tx, b: BookingRow, c: ChangeRow, newTotal: number): Promise<{ backs: WeatherChangeBack[], paidInFull: boolean }> {
  const payers = await tx.select().from(bookingPayer).where(eq(bookingPayer.bookingId, b.id))
  const total = newTotal - b.inStayPesewas
  const { payments, refunds } = tripMoney(await tx.select().from(payment).where(eq(payment.bookingId, b.id)), [...await tx.select().from(paymentRefund).where(eq(paymentRefund.bookingId, b.id)), ...await changesOwedBack(tx, b.id)])
  const added = c.differencePesewas <= 0
    ? []
    : c.parts ? c.parts.map(p => ({ payerId: p.paidById ?? p.payerId, amountPesewas: p.payPesewas })) : [{ payerId: payers.find(p => p.number === 1)!.id, amountPesewas: c.payPesewas }]
  const r = sharesAfterChange(payers, payments, refunds, total, added, (await getSplitSettings()).minSharePesewas)
  for (const x of r.changes) await tx.update(bookingPayer).set({ sharePesewas: x.sharePesewas }).where(eq(bookingPayer.id, x.id))
  const backs = r.backs.flatMap(o => splitRefund(o.amountPesewas, payments.filter(p => p.payerId === o.payerId && p.status === 'success').map(p => ({ id: p.id, reference: p.reference, paidAt: p.paidAt, refundable: paymentNet(p, refunds).refundable, payerId: p.payerId })))
    .map(s => ({ payerId: o.payerId, paymentId: s.id, amountPesewas: s.amountPesewas })))
  const owed = backs.map(x => ({ paymentId: x.paymentId, amountPesewas: x.amountPesewas, status: 'pending', weatherChangeId: c.id }))
  return { backs, paidInFull: splitPaidInFull({ totalPesewas: total }, withChanges(payers, r.changes), payments, [...refunds, ...owed]) }
}

/* ----------------------------------------------------------------- paying */

/**
 * The guest pays the difference (D261): the amount is the change's, worked
 * out by the server on the last yes (never the request), only while it's
 * held and before its deadline. A second tap within 30 minutes reopens the
 * same checkout. Paid by the organiser (payer 1), as a balance payment
 * pointing at the change; nothing here marks anything paid. When each payer
 * pays their part (#642, D288), `by.payer` pays their own, and the organiser
 * can pay `rest`: every part nobody has paid yet.
 */
export async function startChangeCheckout(code: string, changeId: string, callbackUrl: string, by: { payer: number, rest?: boolean } = { payer: 1 }) {
  const db = getAdminDB()
  const secretKey = String(useRuntimeConfig().paystackSecretKey || '')
  if (!secretKey) throw new BookingError(503, 'Paystack is not configured')
  return db.transaction(async (tx) => {
    const [found] = await tx.select({ id: booking.id }).from(booking).where(eq(booking.code, code)).limit(1)
    if (!found) throw new BookingError(404, 'Booking not found')
    await tx.execute(sql`select id from booking where id = ${found.id}::uuid for update`)
    const [b] = await tx.select().from(booking).where(eq(booking.id, found.id)).limit(1)
    const [c] = await tx.select().from(weatherChange).where(and(eq(weatherChange.id, changeId), eq(weatherChange.bookingId, b!.id))).limit(1)
    if (!c) throw new BookingError(404, 'Change not found')
    const [{ now }] = (await tx.execute(sql`select now() as now`)).rows as Array<{ now: Date | string }>
    if (c.status !== 'held' || !c.holdUntil || c.holdUntil.getTime() <= new Date(now).getTime()) throw new BookingError(409, c.status === 'applied' ? 'This change is paid and done.' : 'The time to pay for this change has run out, so your plan stays as it was.')
    if (!['confirmed', 'balance_due', 'paid'].includes(b!.status)) throw new BookingError(409, 'This booking isn\'t going ahead.')
    // Two held before one stop at a time could ask (#901, D397): never paid for once the night is there
    if (nightAlreadyAdded(c, b!)) throw new BookingError(409, 'Your trip has the extra night already, so there\'s nothing to pay for this one.')
    const [payer] = await tx.select().from(bookingPayer).where(and(eq(bookingPayer.bookingId, b!.id), eq(bookingPayer.number, by.payer))).limit(1)
    if (!payer || (by.payer !== 1 && !c.parts)) throw new BookingError(404, 'You have no part to pay of this change.')
    const unpaid = (c.parts ?? []).filter(p => !p.paymentId)
    const due = !c.parts ? c.payPesewas : (by.rest && payer.number === 1 ? unpaid : unpaid.filter(p => p.payerId === payer.id)).reduce((n, p) => n + p.payPesewas, 0)
    if (due <= 0) throw new BookingError(409, 'Your part of this change is paid.')
    const payments = await tx.select().from(payment).where(eq(payment.bookingId, b!.id)).orderBy(desc(payment.createdAt))
    if (!c.parts && payments.some(p => p.weatherChangeId === c.id && p.status === 'success')) throw new BookingError(409, 'This change is paid; it\'s being applied.')
    const open = payments.find(p => p.weatherChangeId === c.id && p.payerId === payer.id && p.coversRest === (!!c.parts && !!by.rest && payer.number === 1) && p.status === 'initialized' && p.authorizationUrl && p.amountPesewas === due && new Date(now).getTime() - p.createdAt.getTime() < CHECKOUT_REUSE_MINUTES * 60_000)
    if (open) return { reference: open.reference, authorizationUrl: open.authorizationUrl!, amountPesewas: open.amountPesewas, purpose: 'change' as const, reused: true }
    const attempt = nextAttempt(payer.id, payments)
    const reference = paymentReference(b!.code, payer.number, attempt)
    const [row] = await tx.insert(payment).values({ organizationId: b!.organizationId, bookingId: b!.id, payerId: payer.id, purpose: 'balance', attempt, reference, amountPesewas: due, weatherChangeId: c.id, coversRest: !!c.parts && !!by.rest && payer.number === 1 }).returning({ id: payment.id })
    const config = useRuntimeConfig()
    const email = receiptEmail(payer.isOrganiser ? b!.contactEmail : payer.email, String(config.public.appContactEmail || process.env.NUXT_APP_CONTACT_EMAIL || ''), b!.code)
    if (!email) throw new BookingError(503, 'Checkout needs NUXT_APP_CONTACT_EMAIL for guests who gave no email')
    const res = await initializeCheckout({ amountPesewas: due, email, reference, bookingCode: b!.code, callbackUrl }, secretKey)
    await tx.update(payment).set({ authorizationUrl: res.authorizationUrl }).where(eq(payment.id, row!.id))
    await trace({ action: 'payment.checkout_started', subject: { type: 'booking', id: b!.code }, facts: { reference, amountPesewas: due, purpose: 'weather_change' } })
    return { reference, authorizationUrl: res.authorizationUrl, amountPesewas: due, purpose: 'change' as const, reused: false }
  })
}

/**
 * A payment for a change, after Paystack's own record agreed and the payment
 * was marked paid inside `tx` (which holds the booking's lock): the change
 * applies if it's still held, or if it ran out after the guest paid at
 * Paystack and its places are still free. Otherwise nothing changes and
 * `refundIfOwed()` gives the payment back in full (`changePaymentRefund()`).
 * One payer's part (#642, D288) waits, held, until every part is in; the last
 * one applies the change with all of them.
 */
export async function settleChangePayment(tx: Tx, b: BookingRow, pay: { id: string, payerId: string, amountPesewas: number, coversRest: boolean, weatherChangeId: string | null, paidAt: Date | null }): Promise<{ note: string, code: string }> {
  const [c] = await tx.select().from(weatherChange).where(eq(weatherChange.id, pay.weatherChangeId!)).for('update')
  if (!c) return { note: 'weather change not found; not applied', code: b.code }
  const now = new Date()
  // Paid at Paystack by the deadline: still held, or ended unpaid by the minute job before the notice came in
  const paidInTime = !!c.holdUntil && (pay.paidAt ?? now).getTime() <= c.holdUntil.getTime()
  const open = paidInTime && (c.status === 'held' || (c.status === 'ended' && c.endedReason === 'unpaid'))
  if (!open || !['confirmed', 'balance_due', 'paid'].includes(b.status)) return { note: `weather change ${c.status}; not applied`, code: b.code }
  let change = c
  if (c.parts) {
    const parts = partsPaidBy(c.parts, pay)
    // Not a part still open (paid already, or by the organiser meanwhile): it goes back
    if (!parts) return { note: 'weather change part not open; not applied', code: b.code }
    const all = parts.every(p => p.paymentId)
    // It had ended and the other parts are going back, or this isn't the last: too late to bring it back
    if (c.status === 'ended' && (!all || await tx.$count(paymentRefund, inArray(paymentRefund.paymentId, parts.map(p => p.paymentId!))))) return { note: 'weather change ended; part not kept', code: b.code }
    await tx.update(weatherChange).set({ parts }).where(eq(weatherChange.id, c.id))
    // Waiting for the others: held, so it counts as nothing on the booking until the change applies (D268)
    if (!all) {
      await tx.update(payment).set({ refundHeldAt: now }).where(eq(payment.id, pay.id))
      return { note: 'weather change part paid; waiting for the others', code: b.code }
    }
    change = { ...c, parts }
  }
  const applied = await applyChange(tx, b, change, now, { paymentId: pay.id })
  if (!applied) {
    await releaseHolds(tx, c.id)
    await tx.update(weatherChange).set({ status: 'ended', endedReason: 'full', endedAt: now, events: addEvent(event('ended', nightAlreadyAdded(c, b) ? { why: 'night_added' } : {})) }).where(eq(weatherChange.id, c.id))
    return { note: 'weather change places gone; not applied', code: b.code }
  }
  return { note: 'weather change applied', code: b.code }
}

/** The parts a payment pays (#642, D288): the payer's own, or everything still open when the organiser asked to pay that; null when it pays none that's open, a second payment for a part already paid included */
function partsPaidBy(parts: WeatherChangePart[], pay: { id: string, payerId: string, amountPesewas: number, coversRest: boolean }): WeatherChangePart[] | null {
  const open = parts.filter(p => !p.paymentId)
  if (!pay.coversRest) {
    const mine = open.find(p => p.payerId === pay.payerId && p.payPesewas === pay.amountPesewas)
    return mine ? parts.map(p => p === mine ? { ...p, paymentId: pay.id } : p) : null
  }
  // Someone may have paid theirs while the organiser was at Paystack: the payment covers what is left, and its extra goes back
  if (!open.length || pay.amountPesewas < open.reduce((n, p) => n + p.payPesewas, 0)) return null
  return parts.map(p => p.paymentId ? p : { ...p, paymentId: pay.id, ...(p.payerId === pay.payerId ? {} : { paidById: pay.payerId }) })
}

/** What a payment for a change that applied brought above the parts it paid (#642, D288): the organiser paid for everyone while someone paid their own */
export async function changePaymentExtra(db: Db | Tx, pay: { id: string, amountPesewas: number, weatherChangeId: string | null }): Promise<number> {
  if (!pay.weatherChangeId) return 0
  const [c] = await db.select({ status: weatherChange.status, parts: weatherChange.parts }).from(weatherChange).where(eq(weatherChange.id, pay.weatherChangeId)).limit(1)
  const mine = c?.status === 'applied' ? c.parts?.filter(p => p.paymentId === pay.id) ?? [] : []
  return mine.length ? pay.amountPesewas - mine.reduce((n, p) => n + p.payPesewas, 0) : 0
}

/** Whether a payment for a change must go back: the change didn't apply with it, or another payment already paid it */
export async function changePaymentRefund(db: Db | Tx, pay: { id: string, weatherChangeId: string | null }): Promise<boolean> {
  if (!pay.weatherChangeId) return false
  const [c] = await db.select({ status: weatherChange.status, appliedPaymentId: weatherChange.appliedPaymentId, parts: weatherChange.parts }).from(weatherChange).where(eq(weatherChange.id, pay.weatherChangeId)).limit(1)
  // A part is kept while the change waits for the others, and once it applied (#642); `refundEndedParts()` sends it back if it ended
  if (c?.parts) return !(['held', 'applied'].includes(c.status) && c.parts.some(p => p.paymentId === pay.id))
  // Only the payment that applied it is kept; any other (a second checkout paid too) goes back
  return c?.status !== 'applied' || c.appliedPaymentId !== pay.id
}

/**
 * What happens to a payment for a change that must go back (D268, System →
 * Weather, as the change was asked): `refund`, given back in full by itself
 * (D71's late payment); or `raise`, held for the host's owners and admins to
 * refund from the booking's page (`refundChangePayment()`), with Josh told.
 * `raise` covers only what the setting names: a payment after the deadline,
 * or a second one for a change already paid. One paid in time whose places
 * went meanwhile is always refunded by itself: the guest did nothing late.
 */
export async function changeLatePayment(db: Db | Tx, pay: { weatherChangeId: string, paidAt: Date | null }): Promise<WeatherRules['latePayment']> {
  const [c] = await db.select({ rules: weatherChange.rules, status: weatherChange.status, holdUntil: weatherChange.holdUntil }).from(weatherChange).where(eq(weatherChange.id, pay.weatherChangeId)).limit(1)
  const late = !c?.holdUntil || (pay.paidAt ?? new Date()).getTime() > c.holdUntil.getTime()
  if (c?.status !== 'applied' && !late) return 'refund'
  return rulesAsMade(WEATHER_RULES, c?.rules).latePayment
}

/**
 * The host's owners and admins refund a payment that paid for a change and
 * bought nothing (D268, when System → Weather raised it rather than refunding
 * by itself): in full, once, with two-step sign-in (the route). Only a
 * successful payment of this booking for this change that the change didn't
 * keep, with no refund yet.
 */
export async function refundChangePayment(code: string, changeId: string, paymentId: string, hostId: string, by: { userId: string }) {
  const db = getAdminDB()
  const [b] = await db.select({ id: booking.id }).from(booking).where(and(eq(booking.code, code), eq(booking.organizationId, hostId))).limit(1)
  if (!b) throw new BookingError(404, 'Booking not found')
  const [pay] = await db.select().from(payment).where(and(eq(payment.id, paymentId), eq(payment.bookingId, b.id), eq(payment.weatherChangeId, changeId))).limit(1)
  if (!pay || pay.status !== 'success') throw new BookingError(404, 'That payment isn\'t one for this change.')
  if (await isWaitingPart(db, changeId, pay.id)) throw new BookingError(409, 'This is one person\'s part of a change the group is still paying. It goes back by itself if the change doesn\'t happen.')
  // Claimed under the payment's row lock: only a held payment, once; the hold comes off as its refund row goes in, so it is never the booking's money in between
  const prepared = await db.transaction(async (tx) => {
    await tx.execute(sql`select id from payment where id = ${pay.id}::uuid for update`)
    const [held] = await tx.update(payment).set({ refundHeldAt: null }).where(and(eq(payment.id, pay.id), sql`${payment.refundHeldAt} is not null`)).returning({ id: payment.id })
    if (!held) throw new BookingError(409, 'This payment isn\'t waiting to be refunded.')
    return prepareRefund(tx, pay.id, { reason: 'late_payment', userId: by.userId })
  })
  await trace({ action: 'payment.weather_change_late_refund', userId: by.userId, subject: { type: 'booking', id: code }, facts: { change: changeId, reference: pay.reference, amountPesewas: prepared.amount } })
  // Josh's notice that it waits to be refunded is done with
  const settleLateNotice = () => db.update(moneyAttention).set({ status: 'resolved', resolvedAt: new Date(), resolvedBy: by.userId }).where(and(eq(moneyAttention.dedupeKey, `change_late:${pay.id}`), eq(moneyAttention.status, 'open')))
  try {
    await sendRefund(prepared, { reason: 'late_payment', userId: by.userId })
  }
  catch (err) {
    if (err instanceof RefundUnclear) {
      // It may have gone (#752): the payment isn't held again, so nobody can send it twice. `sendRefund()` has raised it
      await settleLateNotice()
      return { sent: true, reference: pay.reference, amountPesewas: prepared.amount, refundsUnclear: [pay.reference] }
    }
    // Paystack refused: its refund row is failed, so the payment is held again for another try
    await db.update(payment).set({ refundHeldAt: new Date() }).where(eq(payment.id, pay.id))
    await raiseAttention({ kind: 'refund_not_started', key: `refund_not_started:${prepared.refundId}`, bookingCode: code, reference: pay.reference, amountPesewas: prepared.amount, detail: `A payment for a weather change that bought nothing was to be refunded, and Paystack refused it: ${String((err as Error).message).slice(0, 150)}` })
    throw new BookingError(502, 'Paystack refused the refund. It\'s still waiting here to try again.')
  }
  await settleLateNotice()
  return { sent: true, reference: pay.reference, amountPesewas: prepared.amount, refundsUnclear: [] as string[] }
}

/** A part the app itself still keeps or sends back (#642, D288): not for a person to refund, unless Paystack refused it once */
export async function isWaitingPart(db: Db | Tx, changeId: string, paymentId: string): Promise<boolean> {
  const [c] = await db.select({ parts: weatherChange.parts }).from(weatherChange).where(eq(weatherChange.id, changeId)).limit(1)
  if (!c?.parts?.some(p => p.paymentId === paymentId)) return false
  return !await db.$count(paymentRefund, eq(paymentRefund.paymentId, paymentId))
}

/**
 * Every minute (#642, D288): a change each payer pays a part of ended (not
 * every part came in time, its places went, or the booking ended), so every
 * part that was paid goes back in full, by itself. Reserved under the
 * booking's lock, so one payment verified at the same moment either applied
 * the change or is refunded, never both. One Paystack refuses is left for the
 * host's owners and admins, with Josh told.
 */
export async function refundEndedParts(): Promise<string[]> {
  const db = getAdminDB()
  const rows = (await db.execute(sql`
    select distinct p.id, p.booking_id, b.code from weather_change c cross join lateral jsonb_array_elements(c.parts) x
      join payment p on p.id = (x->>'paymentId')::uuid join booking b on b.id = p.booking_id
    where c.status = 'ended' and c.parts is not null and p.status = 'success' and p.refund_held_at is not null
      and not exists (select 1 from payment_refund r where r.payment_id = p.id)
    limit 100`)).rows as Array<{ id: string, booking_id: string, code: string }>
  const out: string[] = []
  for (const r of rows) {
    const prepared = await db.transaction(async (tx) => {
      await tx.execute(sql`select id from booking where id = ${r.booking_id}::uuid for update`)
      const [pay] = await tx.select().from(payment).where(eq(payment.id, r.id)).for('update')
      const [c] = await tx.select({ status: weatherChange.status }).from(weatherChange).where(eq(weatherChange.id, pay!.weatherChangeId!)).limit(1)
      if (c?.status !== 'ended' || !pay!.refundHeldAt || await tx.$count(paymentRefund, eq(paymentRefund.paymentId, r.id))) return null
      await tx.update(payment).set({ refundHeldAt: null }).where(eq(payment.id, r.id))
      return prepareRefund(tx, r.id, { reason: 'late_payment' })
    })
    if (!prepared) continue
    await trace({ action: 'booking.payment_refunded', subject: { type: 'booking', id: r.code }, outcome: 'pending', facts: { reference: prepared.reference, reason: 'late_payment', weatherChangePart: true } })
    try {
      await sendRefund(prepared, { reason: 'late_payment' })
      out.push(`${r.code}: part ${prepared.reference} refunded`)
    }
    catch (err) {
      // No clear answer (#752): not held again, and `sendRefund()` has raised it
      if (err instanceof RefundUnclear) {
        out.push(`${r.code}: part ${prepared.reference}, no clear answer`)
        continue
      }
      await db.update(payment).set({ refundHeldAt: new Date() }).where(eq(payment.id, r.id))
      await raiseAttention({ kind: 'refund_not_started', key: `refund_not_started:${prepared.refundId}`, bookingCode: r.code, reference: prepared.reference, amountPesewas: prepared.amount, detail: `One person's part of a weather change that didn't happen was to go back, and Paystack refused it: ${String((err as Error).message).slice(0, 150)}${refundTooSmall(err) ? '' : '. Refund it from the booking\'s page.'}` })
    }
  }
  return out
}

/* ------------------------------------------------------------------ ending */

/**
 * Every minute (D261): a change held past its deadline ends unpaid, its
 * places go back and nothing is charged; a change still asked once its day
 * has come ends; any open change on a booking that ended ends with it.
 */
export async function endChanges(now = new Date()): Promise<string[]> {
  const db = getAdminDB()
  const rows = (await db.execute(sql`
    select c.id, c.booking_id, b.code,
      case when b.status not in ('confirmed', 'balance_due', 'paid') then 'booking_ended'
        when c.status = 'held' and c.hold_until <= now() then 'unpaid'
        else 'day_started' end as reason
    from weather_change c join booking b on b.id = c.booking_id
    where c.status in ('asked', 'held') and (
      b.status not in ('confirmed', 'balance_due', 'paid')
      or (c.status = 'held' and c.hold_until <= now())
      or (c.status = 'asked' and least(c.from_date, c.to_date) <= current_date))
    order by c.asked_at limit 50`)).rows as Array<{ id: string, booking_id: string, code: string, reason: 'unpaid' | 'day_started' | 'booking_ended' }>
  const out: string[] = []
  for (const r of rows) {
    const ended = await db.transaction(async (tx) => {
      await tx.execute(sql`select id from booking where id = ${r.booking_id}::uuid for update`)
      const [c] = await tx.select().from(weatherChange).where(eq(weatherChange.id, r.id)).for('update')
      if (!c || !(CHANGE_OPEN as readonly string[]).includes(c.status)) return false
      // A payment verified meanwhile applied it under this same lock, so the status above is the truth
      await releaseHolds(tx, c.id)
      await tx.update(weatherChange).set({ status: 'ended', endedReason: r.reason, endedAt: now, events: addEvent(event('ended')) }).where(eq(weatherChange.id, c.id))
      return true
    })
    if (!ended) continue
    await trace({ action: 'booking.weather_change_ended', subject: { type: 'booking', id: r.code }, facts: { change: r.id, reason: r.reason } })
    out.push(`${r.code}: ended (${r.reason})`)
  }
  return out
}

/* --------------------------------------------------------------- refunding */

/** What a change owes back, by payment: each payer's own part as worked out when it applied (#642, D288), else over the trip's payments, newest first */
function backParts(c: ChangeRow, pays: Array<typeof payment.$inferSelect>, refs: Array<typeof paymentRefund.$inferSelect>): Array<{ id: string, reference: string, amountPesewas: number }> {
  const left = (id: string) => paymentNet(pays.find(p => p.id === id)!, refs).refundable
  if (c.backs) return c.backs.map(x => ({ id: x.paymentId, reference: pays.find(p => p.id === x.paymentId)!.reference, amountPesewas: Math.min(x.amountPesewas, left(x.paymentId)) })).filter(x => x.amountPesewas > 0)
  return splitRefund(c.backPesewas, tripMoney(pays, refs).payments.filter(p => p.status === 'success').map(p => ({ id: p.id, reference: p.reference, paidAt: p.paidAt, refundable: left(p.id), payerId: p.payerId })))
}

/**
 * Sends what a change owes back (D261, D104): by the host's owners and admins
 * (the route checks two-step sign-in), once. Claimed under the booking's lock
 * before Paystack is asked, so two taps send once; spread over the payments
 * newest first, each as a pending refund row first (D70). A refusal is raised
 * for Josh and the claim stays, so it is never sent twice by retrying here.
 */
export async function sendChangeRefund(code: string, changeId: string, hostId: string, by: { userId: string }) {
  const db = getAdminDB()
  const done = await db.transaction(async (tx) => {
    const [b0] = await tx.select({ id: booking.id }).from(booking).where(and(eq(booking.code, code), eq(booking.organizationId, hostId))).limit(1)
    if (!b0) throw new BookingError(404, 'Booking not found')
    await tx.execute(sql`select id from booking where id = ${b0.id}::uuid for update`)
    await tx.execute(sql`select id from payment where booking_id = ${b0.id}::uuid order by id for update`)
    const [c] = await tx.select().from(weatherChange).where(and(eq(weatherChange.id, changeId), eq(weatherChange.bookingId, b0.id))).for('update')
    if (!c) throw new BookingError(404, 'Change not found')
    if (c.status !== 'applied' || c.backPesewas <= 0) throw new BookingError(409, 'This change owes nothing back.')
    if (c.refundSentAt) throw new BookingError(409, 'This refund has already been sent.')
    const [bs] = await tx.select({ status: booking.status }).from(booking).where(eq(booking.id, b0.id)).limit(1)
    if (!['confirmed', 'balance_due', 'paid', 'completed'].includes(bs!.status)) throw new BookingError(409, 'The booking has ended, so its cancellation decided what goes back.')
    const [pays, refs] = await Promise.all([tx.select().from(payment).where(eq(payment.bookingId, b0.id)), tx.select().from(paymentRefund).where(eq(paymentRefund.bookingId, b0.id))])
    const shares = backParts(c, pays, refs)
    if (shares.reduce((n, s) => n + s.amountPesewas, 0) < c.backPesewas) throw new BookingError(409, 'There isn\'t that much left to refund on this booking\'s payments.')
    const prepared: Array<{ reference: string, amount: number, p: PreparedRefund }> = []
    for (const s of shares) prepared.push({ reference: s.reference, amount: s.amountPesewas, p: await prepareRefund(tx, s.id, { amountPesewas: s.amountPesewas, reason: 'admin', userId: by.userId }) })
    await tx.update(paymentRefund).set({ weatherChangeId: c.id }).where(inArray(paymentRefund.id, prepared.map(x => x.p.refundId)))
    await tx.update(weatherChange).set({ refundSentAt: new Date(), refundSentBy: by.userId, events: addEvent(event('refund_sent')) }).where(eq(weatherChange.id, c.id))
    return { prepared, amount: c.backPesewas }
  })
  await trace({ action: 'payment.weather_change_refund', userId: by.userId, subject: { type: 'booking', id: code }, facts: { change: changeId, amountPesewas: done.amount } })
  // If a person had to be told that it waits (#949, D398), that is done with
  await db.update(moneyAttention).set({ status: 'resolved', resolvedAt: new Date(), resolvedBy: by.userId }).where(and(eq(moneyAttention.dedupeKey, `untold:refund_due:${changeId}`), eq(moneyAttention.status, 'open')))
  const started: string[] = []
  const notStarted: string[] = []
  const unclear: string[] = []
  for (const x of done.prepared) {
    try {
      await sendRefund(x.p, { reason: 'admin', userId: by.userId })
      started.push(x.reference)
    }
    catch (err) {
      // No clear answer (#752): it counts as on its way, and `sendRefund()` has raised it
      if (err instanceof RefundUnclear) {
        unclear.push(x.reference)
        continue
      }
      notStarted.push(x.reference)
      await raiseAttention({ kind: 'refund_not_started', key: `refund_not_started:${x.p.refundId}`, bookingCode: code, reference: x.reference, amountPesewas: x.amount, detail: `A weather change owed ${(x.amount / 100).toFixed(2)} ghCedis back on ${x.reference}, and Paystack refused it: ${String((err as Error).message).slice(0, 150)}` })
    }
  }
  return { sent: true, amountPesewas: done.amount, refundsStarted: started, refundsNotStarted: notStarted, refundsUnclear: unclear }
}

/* ---------------------------------------------------------------- messages */

const countsOf = (priced: PricedChange) => ({ count: priced.count ?? null, nightCount: priced.nightCount ?? null, nightsAt: priced.nights?.map(n => n.label) ?? null, also: priced.also?.map(a => ({ label: a.label, time: a.time, count: a.count })) ?? null })
const summaryOf = (c: ChangeRow, label: string): ChangeSummary => ({ kind: c.kind as ChangeKind, label, fromDate: c.fromDate, fromTime: c.fromTime, toDate: c.toDate, toTime: c.toTime, extraNight: c.extraNight, swapLabel: c.swapLabel, ...countsOf(c.priced) })

/** A swap's number, in words, for the `people` its stop is for (#900, D412); null for the next day */
const swapForOf = (priced: PricedChange, people: number) => priced.swap ? swapTakes(priced.swap, people) : null

/** The change as one supplier hears it: how many a swap is for (#900, D412), and of a group's several stays only its own (#914, D413) */
function toldTo(change: ChangeSummary, priced: PricedChange, organizationId: string, people: number): ChangeSummary {
  const own = priced.nights?.filter(n => n.supplierId === organizationId)
  if (priced.also) change = stopsOfSupplier(change, [{ label: change.label, time: change.toTime, count: change.count ?? null, supplierId: priced.stopSupplierId }, ...priced.also], organizationId)
  return { ...change, swapFor: swapForOf(priced, people), ...(own ? { nightsAt: own.map(n => n.label), nightCount: nightCountOf(own) } : {}) }
}

/** A message about one change event, once per channel, recorded in `told` under the event's key */
function changeLedger(changeId: string, key: string, again: string[] = ['failed']): Ledger {
  const db = getAdminDB()
  const retry = sql.join(again.map(a => sql`${a}`), sql`, `)
  return {
    async claim(channel) {
      const got = (await db.execute(sql`
        update weather_change set told = jsonb_set(told, array[${key}::text], coalesce(told->${key}::text, '{}'::jsonb) || jsonb_build_object(${channel}::text, 'sending'))
        where id = ${changeId}::uuid and (told->${key}::text->>${channel}::text is null or told->${key}::text->>${channel}::text in (${retry}))
        returning id`)).rows[0]
      if (got) return { claimed: true }
      const [now] = (await db.execute(sql`select told->${key}::text->>${channel}::text as s from weather_change where id = ${changeId}::uuid`)).rows as Array<{ s: string | null }>
      return { claimed: false, status: now?.s ?? 'sending' }
    },
    async mark(channel, status) {
      await db.execute(sql`update weather_change set told = jsonb_set(told, array[${key}::text], coalesce(told->${key}::text, '{}'::jsonb) || jsonb_build_object(${channel}::text, ${status}::text)) where id = ${changeId}::uuid`)
    },
    // Else the job finds nothing for the event and takes it up again every minute (#817, D349). A text refused before isn't tried again, so its `failed` goes
    async noteWhatsApp(status) {
      await db.execute(sql`
        update weather_change set told = jsonb_set(told, array[${key}::text], (case when told->${key}::text->>'sms' = 'failed' then (told->${key}::text) - 'sms' else coalesce(told->${key}::text, '{}'::jsonb) end) || jsonb_build_object('whatsapp', ${status}::text))
        where id = ${changeId}::uuid`)
    }
  }
}

/** Email to an organisation's owners and admins through the outbox; the status, never the address */
async function emailOwners(orgId: string, msg: { subject: string, text: string }, key: string, fallback: boolean): Promise<string> {
  const db = getAdminDB()
  const s = receiptSettings()
  // In one order, so a repeat is the same message to Resend, which drops it by its key
  const staff = (await db.select({ email: userTable.email }).from(member).innerJoin(userTable, eq(userTable.id, member.userId))
    .where(and(eq(member.organizationId, orgId), inArray(member.role, ['owner', 'admin']))).orderBy(asc(userTable.email))).map(e => e.email).filter(Boolean)
  const to = staff.length ? staff : fallback ? attentionRecipients() : []
  if (!to.length) return 'no_address'
  if (s.missing.length) return 'not_configured'
  const res = await resendInstance.emails.send({ from: `${s.brand.name} <${s.from}>`, to, subject: msg.subject, text: msg.text }, { idempotencyKey: key })
    .catch((err: Error) => ({ data: null, error: { name: 'thrown', message: err.message } }))
  const outcome = emailOutcome(res)
  return outcome === 'failed' ? `failed: ${safeSubject(String(res.error!.message)).slice(0, 80)}` : outcome
}

/**
 * A change ask to a partner's business number (#715, D339): WhatsApp with Yes
 * and No while it is on; a text when it is off or refused, to a partner with
 * a login, since the text's link needs one. Null with no number on file.
 */
async function askByPhone(c: ChangeRow, r: { code: string, surprise: boolean }, orgId: string, p: { slug: string, login: boolean, asks: Array<ReturnType<typeof changeAskNotice>> }): Promise<Sent | null> {
  const [profile] = await getAdminDB().select({ phone: partnerProfile.whatsappContact }).from(partnerProfile).where(eq(partnerProfile.organizationId, orgId)).limit(1)
  if (!profile?.phone) return null
  const target = { bookingId: c.bookingId, code: r.code, audience: 'partner' as const, kind: 'partner_change', subject: `${c.id}:${orgId}`, lineId: c.lineId }
  const words = changeTemplate({ changeId: c.id, partnerId: orgId, what: p.asks.map(a => a.what).join(', and '), code: r.code, surprise: r.surprise, slug: p.slug })
  return phoneOnce(target, async () => p.login
    ? sendToPhone(target, profile.phone!, words, p.asks[0]!.sms.replace(p.asks[0]!.short, p.asks.map(a => a.short).join(' and ')))
    : { channel: 'whatsapp', ...await sendTemplate(target, profile.phone!, words, null) })
}

/**
 * Every minute: each supplier of a new ask is told once (D261), as a move is
 * (D181, D229). A partner with a login, by email to its owners and admins,
 * with the link to its Home; any partner on its business number
 * (`askByPhone()`); without a login the
 * host's owners and admins by email (else the attention addresses), to call
 * the partner or answer for their own stop on the booking's page. No guest details.
 *
 * Each message has its own row before it is sent (`sendOnce.ts`, #949, D398):
 * one a stop or a refusal left out is taken up again, the others aren't.
 * `notified_at` says nothing is left to try. An ask nobody could be told of
 * for a day is raised for a person, who calls them.
 */
export async function notifyChangeAsks(): Promise<string[]> {
  const db = getAdminDB()
  const rows = (await db.execute(sql`
    select c.id, b.code, l.label, coalesce(l.guests, b.guests)::int as people, h.slug as host_slug,
      exists (select 1 from group_plan gp where gp.id = b.group_plan_id and gp.surprise is not null) as surprise
    from weather_change c join booking b on b.id = c.booking_id join booking_line l on l.id = c.line_id join organization h on h.id = c.organization_id
    where c.status = 'asked' and c.notified_at is null and b.status in ('confirmed', 'balance_due', 'paid')
    order by c.asked_at limit 200`)).rows as Array<{ id: string, code: string, label: string, people: number, host_slug: string, surprise: boolean }>
  const s = receiptSettings()
  const out: string[] = []
  for (const r of rows) {
    const [c] = await db.select().from(weatherChange).where(eq(weatherChange.id, r.id)).limit(1)
    const whole = summaryOf(c!, r.label)
    const results: string[] = []
    // Who each message was for, by organisation: someone reached one way needn't be raised for another that was refused
    const sent: Array<Sent & { orgId: string }> = []
    // One answer is for everything a partner supplies, so its phone gets one message that names it all
    const phones = new Map<string, { slug: string, login: boolean, asks: Array<ReturnType<typeof changeAskNotice>> }>()
    // Only who hasn't answered: a yes on their Home or by phone says they know
    for (const sup of c!.suppliers.filter(x => !x.answer)) {
      const change = toldTo(whole, c!.priced as PricedChange, sup.organizationId, r.people)
      // Two stays have the same role, so each message is on record and tried again by its supplier's own key (#914, D413)
      const key = supplierKey(c!.suppliers, sup)
      const [org] = (await db.execute(sql`
        select o.slug, (o.is_partner and o.id <> ${c!.organizationId}::uuid) as is_partner, (o.id <> ${c!.organizationId}::uuid and o.is_partner and exists (select 1 from member m where m.organization_id = o.id and m.role in ('owner', 'admin'))) as has_login
        from organization o where o.id = ${sup.organizationId}::uuid`)).rows as Array<{ slug: string, is_partner: boolean, has_login: boolean }>
      if (org?.is_partner) {
        const p = phones.get(sup.organizationId) ?? { slug: org.slug, login: org.has_login, asks: [] }
        p.asks.push(changeAskNotice({ role: sup.role, change, code: r.code, link: `${s.base}/admin/${org.slug}/partner`, brand: s.brand, surprise: r.surprise }))
        phones.set(sup.organizationId, p)
      }
      const target = { bookingId: c!.bookingId, code: r.code, audience: org?.has_login ? 'partner' as const : 'staff' as const, kind: 'change_ask', subject: `${c!.id}:${key}`, lineId: c!.lineId }
      const email = await emailOnce(target, () => org?.has_login
        ? emailOwners(sup.organizationId, changeAskNotice({ role: sup.role, change, code: r.code, link: `${s.base}/admin/${org.slug}/partner`, brand: s.brand, surprise: r.surprise }), `change-ask-${c!.id}-${key}`, false)
        : emailOwners(c!.organizationId, changeAskNotice({ role: sup.role, change, code: r.code, link: `${s.base}/admin/${r.host_slug}/bookings/${r.code}`, brand: s.brand, surprise: r.surprise, staffFor: sup.organizationId === c!.organizationId ? null : sup.name }), `change-ask-staff-${c!.id}-${key}`, true))
      if (email.tried) results.push(`${key} ${org?.has_login ? '' : 'staff '}email ${email.tried}`)
      sent.push({ ...email, orgId: sup.organizationId })
    }
    for (const [orgId, p] of phones) {
      const phone = await askByPhone(c!, r, orgId, p)
      if (phone) {
        if (phone.tried) results.push(`${p.slug} ${phone.tried}`)
        sent.push({ ...phone, orgId })
      }
      else if (p.login && results.length) results.push(`${p.slug} sms no_address`)
    }
    if (results.length) {
      const refused = results.some(x => x.includes('failed'))
      await trace({ action: 'partner.change_told', subject: { type: 'booking', id: r.code }, outcome: refused ? 'failure' : 'success', facts: { change: r.id }, words: { about: results.join('; ') } })
      out.push(`${r.code}: ${results.join('; ')}`)
    }
    // Reached one way needn't be raised for another that was refused. One item a supplier, so a second isn't lost behind the first
    let raised = true
    for (const orgId of new Set(sent.map(x => x.orgId))) {
      const theirs = sent.filter(x => x.orgId === orgId)
      if (theirs.some(x => x.went) || !theirs.some(x => needsCall(x, c!.fromDate))) continue
      const name = c!.suppliers.find(x => x.organizationId === orgId)!.name
      if (!await raiseUntold(`ask:${c!.id}:${orgId}`, r.code, `A guest asked for a weather change to ${stopsFrom(toldTo(whole, c!.priced as PricedChange, orgId, r.people))}, and ${name} couldn't be told: every message was refused. Call them, then record their yes or no on the booking's page. The ask ends by itself when that day comes.`)) raised = false
    }
    if (!raised || sent.some(x => x.state === 'waiting')) continue
    await db.execute(sql`update weather_change set notified_at = now() where id = ${r.id}::uuid and notified_at is null`)
  }
  return out
}

/**
 * Whether a change's suppliers still have to hear its outcome (#839, D361),
 * by what `told['suppliers:<applied|ended>']` says of the round: never begun;
 * or `sending` (the server stopped part way) or `failed` (an email was
 * refused), tried again after 10 minutes and then less and less often, for 23
 * hours. Resend drops a repeat by its key for 24, so nobody is told twice.
 */
const suppliersDue = (round: SQL) => {
  // A round from before the times were kept goes by when the change applied or ended, which nothing moves later
  const outcome = sql`case c.status when 'applied' then c.applied_at else c.ended_at end`
  const since = sql`coalesce((${round}->>'since')::timestamptz, ${outcome})`
  return sql`(${round} is null or (${round}->>'email' in ('sending', 'failed') and ${since} > now() - make_interval(hours => ${TRY_AGAIN_HOURS})
    and coalesce((${round}->>'at')::timestamptz, ${outcome}) < now() - greatest(make_interval(mins => ${TRY_AGAIN_MINUTES}), (now() - ${since}) / 4)))`
}

/**
 * Whether a change's outcome is still so (#839, D361). Ended: no later change
 * of the stop has applied. Applied: the booking is going ahead, and the stop
 * (or the one swapped in) is still where the change put it.
 */
async function stillStands(c: ChangeRow, kind: 'applied' | 'ended', lines = stopsIn(c)): Promise<boolean> {
  const [r] = (await getAdminDB().execute(kind === 'ended'
    ? sql`select not exists (select 1 from weather_change n where (${sql.join(lines.map(id => changeCovers(sql`${id}::uuid`, sql`n`)), sql` or `)}) and n.status = 'applied' and n.asked_at > ${c.askedAt.toISOString()}::timestamptz) as ok`
    : c.kind === 'swap'
      ? sql`select exists (select 1 from booking b join booking_line l on l.booking_id = b.id where ${ON_BOOKING(c)} and l.product_id = ${c.swapProductId}::uuid and l.start_time = ${c.toTime}) as ok`
      : sql`select (select count(*) from booking b join booking_line l on l.booking_id = b.id where ${ON_BOOKING(c)} and l.id in (${sql.join(lines.map(id => sql`${id}::uuid`), sql`, `)})
          and l.start_time = case l.id ${sql.join([sql`when ${c.lineId}::uuid then ${c.toTime}`, ...alsoIn(c).map(a => sql`when ${a.lineId}::uuid then ${a.time}`)], sql` `)} end) = ${lines.length} as ok`)).rows as Array<{ ok: boolean }>
  return !!r?.ok
}
/** A live line of a booking going ahead, on the day the change moved it to */
const ON_BOOKING = (c: ChangeRow) => sql`b.id = ${c.bookingId}::uuid and b.status in ('confirmed', 'balance_due', 'paid') and l.status not in ('cancelled', 'declined') and l.on_date = ${c.toDate}::date`
/** The stops of a change that are this supplier's to hear of: its own when several move together, else all of it (#1008) */
const stopsFor = (c: ChangeRow, organizationId: string): string[] => {
  const pr = c.priced as PricedChange
  const own = pr.also ? [...(pr.stopSupplierId === organizationId ? [c.lineId] : []), ...pr.also.filter(a => a.supplierId === organizationId).map(a => a.lineId)] : []
  return own.length ? own : stopsIn(c)
}

/** Whether a step of a change is still what the guest should hear on a later try (#831, D362): the latest one, and so */
async function stepStands(c: ChangeRow, e: WeatherChangeEvent): Promise<boolean> {
  if (e.key !== c.events.at(-1)?.key) return false
  if (e.kind === 'held') return !!c.holdUntil && c.holdUntil.getTime() > Date.now()
  // Whatever overtakes these adds a step of its own
  if (e.kind === 'asked' || e.kind === 'answer' || e.kind === 'refund_sent') return true
  return stillStands(c, e.kind === 'applied' ? 'applied' : 'ended')
}

/**
 * Tells a change's suppliers what came of it (D261): applied, or ended; on a
 * swap, the partner whose stop goes as well. One run at a time takes the round
 * (`suppliersDue()`), and each supplier's own outcome is kept as it is known
 * (`told['supplier:<applied|ended>:<supplierKey()>']`), so a later run tells only those
 * a crash or a refusal left out (#839, D361). By then the news may be old:
 * what no longer stands (`stillStands()`) isn't told, but a partner whose stop
 * was swapped away always is. Null when there is nothing to do.
 */
async function tellOutcome(c: ChangeRow, code: string, label: string, people: number, kind: 'applied' | 'ended', brand: ReturnType<typeof receiptSettings>['brand']): Promise<string | null> {
  const db = getAdminDB()
  const key = `suppliers:${kind}`
  const round = sql`c.told->${key}::text`
  const [mine] = (await db.execute(sql`
    update weather_change c set told = c.told || jsonb_build_object(${key}::text, jsonb_build_object('email', 'sending', 'at', now(), 'since', case when ${round} is null then now() else coalesce((${round}->>'since')::timestamptz, c.applied_at, c.ended_at) end))
    where c.id = ${c.id}::uuid and c.status = ${kind} and ${suppliersDue(round)} returning c.told`)).rows as Array<{ told: ChangeRow['told'] }>
  if (!mine) return null
  const change = summaryOf(c, label)
  const word = (organizationId: string) => {
    const what = changeWords(toldTo(change, c.priced as PricedChange, organizationId, people))
    return kind === 'applied' ? `Confirmed: ${what}.` : `Not going ahead: ${what}. Everything stays as it was.`
  }
  const to: Array<{ organizationId: string, name: string, key: string, text: string }> = c.suppliers.map(sup => ({ organizationId: sup.organizationId, name: sup.name, key: supplierKey(c.suppliers, sup), text: word(sup.organizationId) }))
  if (kind === 'applied' && c.kind === 'swap') {
    const [gone] = (await db.execute(sql`select l.supplier_organization_id as id, o.name from booking_line l left join organization o on o.id = l.supplier_organization_id where l.id = ${c.lineId}::uuid`)).rows as Array<{ id: string | null, name: string | null }>
    to.push({ organizationId: gone?.id ?? c.organizationId, name: gone?.name ?? '', key: 'dropped', text: `Cancelled: ${label || 'the stop'} on ${whenWords(c.fromDate, c.fromTime)} was swapped for an indoor stop because of the weather, so the guests won't come. What your terms keep for it is on your payout list.` })
  }
  const results: string[] = []
  const keep = (own: string, outcome: string) => db.execute(sql`update weather_change set told = told || jsonb_build_object(${own}::text, jsonb_build_object('email', ${outcome}::text)) where id = ${c.id}::uuid`)
  for (const t of to) {
    const own = `supplier:${kind}:${t.key}`
    const had = mine.told[own]?.email
    if (had && had !== 'failed') continue
    if (t.key !== 'dropped' && !await stillStands(c, kind, stopsFor(c, t.organizationId))) {
      await keep(own, 'out_of_date')
      results.push(`${t.key} out_of_date`)
      continue
    }
    const result = await tellSupplier(t.organizationId, c.organizationId, t.name, { subject: `${kind === 'applied' ? (t.key === 'dropped' ? 'Cancelled' : 'Confirmed') : 'Not going ahead'}: weather change (${code})`, text: [t.text, '', `Booking ${code}.`, brandSignOff(brand)].join('\n') }, `change-${kind}-${c.id}-${t.key}`)
    // Its key went before with other words: after a crash that one got there; after a clear refusal nobody can say, so it stays refused
    const got = result.replace('repeat', had === 'failed' ? 'failed' : 'sent')
    results.push(`${t.key} ${got}`)
    await keep(own, got.includes('failed') ? 'failed' : got.replace(/^staff /, ''))
  }
  // Stopped after the last one and before the round was closed: the history gets what they were told then
  if (!results.length) results.push(...to.map(t => `${t.key} ${mine.told[`supplier:${kind}:${t.key}`]?.email ?? ''}`))
  const refused = results.some(x => x.includes('failed'))
  await db.execute(sql`update weather_change set told = jsonb_set(told, array[${key}::text, 'email'], to_jsonb(${refused ? 'failed' : 'done'}::text)) where id = ${c.id}::uuid`)
  await trace({ action: 'partner.change_told', subject: { type: 'booking', id: code }, outcome: refused ? 'failure' : 'success', facts: { change: c.id, outcome: kind }, words: { about: results.join('; ') } })
  return `${code} suppliers told ${kind}: ${results.join('; ')}`
}

/** How far back outcomes nobody heard are looked for: a job off for a few days still finds them, older ones are past their day */
const UNHEARD_DAYS = 4

/**
 * Every minute: a change's outcome a supplier still hasn't heard after a day of
 * tries (D361) is raised for a person, who calls them (#949, D398): a partner
 * whose stop was swapped away may be expecting the guests. News that no longer
 * stands isn't raised, as it isn't told. Then the round is closed.
 */
export async function raiseUntoldOutcomes(): Promise<string[]> {
  const db = getAdminDB()
  const round = sql`c.told->('suppliers:' || c.status)`
  const rows = (await db.execute(sql`
    select c.id, b.code, l.label, l.supplier_organization_id as dropped_id, o.name as dropped_name from weather_change c join booking b on b.id = c.booking_id join booking_line l on l.id = c.line_id left join organization o on o.id = l.supplier_organization_id
    where c.status in ('applied', 'ended') and ${round}->>'email' in ('sending', 'failed')
      and coalesce((${round}->>'since')::timestamptz, c.applied_at, c.ended_at) between now() - make_interval(days => ${UNHEARD_DAYS}) and now() - make_interval(hours => ${TRY_AGAIN_HOURS})
    order by c.updated_at limit 50`)).rows as Array<{ id: string, code: string, label: string, dropped_id: string | null, dropped_name: string | null }>
  const out: string[] = []
  for (const r of rows) {
    const [c] = await db.select().from(weatherChange).where(eq(weatherChange.id, r.id)).limit(1)
    const kind = c!.status as 'applied' | 'ended'
    const unheard = (key: string) => ['failed', undefined].includes(c!.told[`supplier:${kind}:${key}`]?.email)
    const who: string[] = []
    for (const x of c!.suppliers) if (unheard(supplierKey(c!.suppliers, x)) && await stillStands(c!, kind, stopsFor(c!, x.organizationId))) who.push(x.name)
    const lines = who.length ? [`${names(who)}: ${kind === 'applied' ? 'confirmed' : 'not going ahead'}, ${changeWords(summaryOf(c!, r.label))}.`] : []
    if (kind === 'applied' && c!.kind === 'swap' && unheard('dropped')) lines.push(`${r.dropped_name ?? 'The stop\'s partner'}: cancelled, ${r.label} on ${whenWords(c!.fromDate, c!.fromTime)}.`)
    if (lines.length && !await raiseUntold(`outcome:${c!.id}:${kind}`, r.code, `Suppliers of a weather change couldn't be told what came of it: the emails couldn't be sent for a day. Call them. ${lines.join(' ')}`)) continue
    await db.execute(sql`update weather_change set told = jsonb_set(told, array[${`suppliers:${kind}`}::text, 'email'], '"gave_up"'::jsonb) where id = ${r.id}::uuid`)
    out.push(`${r.code}: outcome not heard after a day${lines.length ? ', raised' : ''}`)
  }
  return out
}

/**
 * Every minute: the guest is told each step of their change once per channel
 * (D261): the ask sent, each yes, a no, the hold with its pay-by time,
 * applied, ended, and the refund sent; the latest one is tried again on a
 * channel that failed, and every 10 minutes while WhatsApp owes it (#831, D362). When
 * it applies or ends, its suppliers are told by email too, on a later run if
 * the server stopped after the guest's (#817), each with its own outcome
 * (`tellOutcome()`, #839, D361). Through `notifyGuest()`.
 */
export async function tellChangeEvents(): Promise<string[]> {
  const db = getAdminDB()
  const rows = (await db.execute(sql`
    select c.id from weather_change c
    where c.updated_at > now() - interval '3 days' and exists (
      select 1 from jsonb_array_elements(c.events) e
      where c.told->(e->>'key') is null or (e->>'key' = c.events->-1->>'key' and ${dueAgain('weather_change', sql`c.id::text || ':' || (e->>'key')`, sql`c.told->(e->>'key')`)})
        or (e->>'kind' = c.status and c.status in ('applied', 'ended') and ${suppliersDue(sql`c.told->('suppliers:' || (e->>'kind'))`)}))
    order by c.updated_at limit 50`)).rows as Array<{ id: string }>
  const s = receiptSettings()
  const out: string[] = []
  for (const r of rows) {
    const [c] = await db.select().from(weatherChange).where(eq(weatherChange.id, r.id)).limit(1)
    if (!c) continue
    const [b] = await db.select().from(booking).where(eq(booking.id, c.bookingId)).limit(1)
    const [l] = await db.select({ label: bookingLine.label, guests: bookingLine.guests }).from(bookingLine).where(eq(bookingLine.id, c.lineId)).limit(1)
    const change = summaryOf(c, l?.label ?? '')
    const link = `${s.base}/booking/${b!.code}?token=${encodeURIComponent(bookingToken(b!.id, b!.onDate, await linkKeep()))}`
    for (const e of c.events) {
      const told = c.told[e.key]
      // Again (#831, D362): only a step that still stands, so nobody hears "pay by six" once it has ended
      if (!told || (await takeAgain('weather_change', `${c.id}:${e.key}`, Object.values(told).includes('failed')) && await stepStands(c, e))) {
        const msg = changeGuestMessage({ kind: e.kind, change, shared: !!b!.split, group: c.parts ? partsView(c.parts) : null, suppliers: c.suppliers.map(x => x.name), supplier: e.supplier, answer: e.answer, payPesewas: c.payPesewas, backPesewas: c.backPesewas, holdUntil: c.holdUntil, endedReason: endedWhy(c), link, brand: s.brand })
        const smsMissing = s.missing.filter(m => m !== 'NUXT_APP_NOTIFY_EMAIL')
        const { summary } = await notifyGuest({
          kind: 'weather_change',
          subject: `${c.id}:${e.key}`,
          booking: { id: b!.id, code: b!.code, contactEmail: b!.contactEmail, contactPhone: b!.contactPhone },
          payer: { isOrganiser: true, email: null, phone: null },
          ledger: changeLedger(c.id, e.key),
          content: {
            email: () => s.missing.length ? { missing: s.missing } : { subject: msg.subject, text: msg.text, from: `${s.brand.name} <${s.from}>`, idempotencyKey: `change-${c.id}-${e.key}` },
            sms: () => smsMissing.length ? { missing: smsMissing } : { text: gsmText(msg.sms), label: `Change for ${b!.code}` },
            whatsapp: () => weatherWhatsApp(b!.code, msg.sms, s.brand, link)
          }
        }).catch((err: Error) => ({ summary: `change message failed: ${String(err.message).slice(0, 60)}` }))
        out.push(`${b!.code} ${e.key}: ${summary}`)
      }
      // The suppliers hear the outcome too (D261): applied, or ended; on a swap, the partner whose stop goes as well
      // What stands: one that ended unpaid and then applied (its payment verified late) is never told as ended after it was confirmed
      if ((e.kind === 'applied' || e.kind === 'ended') && e.kind === c.status) {
        const told = await tellOutcome(c, b!.code, l?.label ?? '', l?.guests ?? b!.guests, e.kind, s.brand)
        if (told) out.push(told)
      }
    }
  }
  return out
}

/**
 * Every minute (#642, D288): everyone but the organiser with a part to pay is
 * told once, when a change is held: what it is, their part, by when, and the
 * group's plan to pay it on. By their own number or email, through the
 * outbox; a failed channel is tried again. The organiser has the change's own
 * messages (`tellChangeEvents()`).
 */
export async function askPartPayers(): Promise<string[]> {
  const db = getAdminDB()
  const rows = await db.select({ c: weatherChange, b: booking, label: bookingLine.label, group: groupPlan.code }).from(weatherChange)
    .innerJoin(booking, eq(booking.id, weatherChange.bookingId)).innerJoin(bookingLine, eq(bookingLine.id, weatherChange.lineId)).innerJoin(groupPlan, eq(groupPlan.id, booking.groupPlanId))
    .where(and(eq(weatherChange.status, 'held'), sql`${weatherChange.parts} is not null`, sql`${weatherChange.holdUntil} > now()`)).orderBy(asc(weatherChange.askedAt)).limit(50)
  const s = receiptSettings()
  const smsMissing = s.missing.filter(m => m !== 'NUXT_APP_NOTIFY_EMAIL')
  const out: string[] = []
  for (const { c, b, label, group } of rows) {
    for (const part of c.parts!.filter(p => p.number !== 1 && !p.paymentId)) {
      const key = `part:${part.number}`
      const told = c.told[key]
      if (told && !Object.values(told).includes('failed')) continue
      const [p] = await db.select().from(bookingPayer).where(eq(bookingPayer.id, part.payerId)).limit(1)
      if (!p) continue
      const msg = changePartMessage({ change: summaryOf(c, label), firstName: p.name, payPesewas: part.payPesewas, holdUntil: c.holdUntil!, link: `${s.base}/g/${group}`, brand: s.brand })
      const { summary } = await notifyGuest({
        kind: 'weather_change',
        booking: { id: b.id, code: b.code, contactEmail: b.contactEmail, contactPhone: b.contactPhone },
        payer: { isOrganiser: false, email: p.email, phone: p.phone },
        ledger: changeLedger(c.id, key),
        content: {
          email: () => s.missing.length ? { missing: s.missing } : { subject: msg.subject, text: msg.text, from: `${s.brand.name} <${s.from}>`, idempotencyKey: `change-${c.id}-${key}` },
          sms: () => smsMissing.length ? { missing: smsMissing } : { text: gsmText(msg.sms), label: `Change for ${b.code}` }
        }
      }).catch((err: Error) => ({ summary: `change message failed: ${String(err.message).slice(0, 60)}` }))
      out.push(`${b.code} ${key}: ${summary}`)
    }
  }
  return out
}

/**
 * Tells one supplier of a change by email (D261): a partner with a login, its
 * owners and admins; the host itself, its owners and admins (else the
 * attention addresses); a partner with no login, the host's owners and admins,
 * asked to pass it on (as D229 does for asks). The status, never the address.
 */
async function tellSupplier(orgId: string, hostId: string, name: string, msg: { subject: string, text: string }, key: string): Promise<string> {
  if (orgId === hostId) return emailOwners(hostId, msg, key, true)
  const [o] = (await getAdminDB().execute(sql`select (o.is_partner and exists (select 1 from member m where m.organization_id = o.id and m.role in ('owner', 'admin'))) as has_login from organization o where o.id = ${orgId}::uuid`)).rows as Array<{ has_login: boolean }>
  if (o?.has_login) return emailOwners(orgId, msg, key, false)
  return `staff ${await emailOwners(hostId, { subject: `Tell ${name}: ${msg.subject}`, text: `${name} can't see this here yet: please tell them.\n\n${msg.text}` }, `${key}-staff`, true)}`
}

/** Not told, or left part way by a stop or a refusal before each email had a row of its own (#949, D398) */
const leftToTell = (told: SQL) => sql`(${told} is null or ${told}->>'email' in ('sending', 'failed'))`

/** Marks a notice on its change once nothing is left to try, so the job stops looking (#949, D398) */
async function toldOnceSettled(changeId: string, key: string, sent: Sent) {
  if (sent.state === 'waiting') return
  await getAdminDB().execute(sql`update weather_change set told = told || jsonb_build_object(${key}::text, jsonb_build_object('email', ${sent.state === 'gave_up' ? 'gave_up' : sent.tried ?? 'done'}::text)) where id = ${changeId}::uuid`)
}

/**
 * When owed money back waits to be sent, the host's owners and admins are told
 * once by email (D104: nothing waits silently), and again while it is refused
 * or a stop left it unsent, for a day; then it is raised for a person (#949, D398). A company's bank transfers
 * can't be sent back from here, so what a cheaper change owes of them goes to
 * whoever pays it by bank (`settleStayOver()`, #846, D360).
 */
export async function tellRefundsToSend(): Promise<string[]> {
  const db = getAdminDB()
  const rows = (await db.execute(sql`
    select c.id, c.booking_id, c.organization_id, c.back_pesewas, b.code, h.slug from weather_change c join booking b on b.id = c.booking_id join organization h on h.id = c.organization_id
    where c.status = 'applied' and c.back_pesewas > 0 and c.refund_sent_at is null and ${leftToTell(sql`c.told->'refund_due'`)}
      -- Once the booking has ended, its cancellation decided what goes back, and this can't be sent (sendChangeRefund)
      and b.status in ('confirmed', 'balance_due', 'paid', 'completed')
    order by c.applied_at limit 200`)).rows as Array<{ id: string, booking_id: string, organization_id: string, back_pesewas: number, code: string, slug: string }>
  const s = receiptSettings()
  const out: string[] = []
  for (const r of rows) {
    const amount = `GH₵${(r.back_pesewas / 100).toFixed(2)}`
    const sent = await emailOnce({ bookingId: r.booking_id, code: r.code, audience: 'staff', kind: 'refund_due', subject: r.id }, () => emailOwners(r.organization_id, { subject: `Send a refund of ${amount} (${r.code})`, text: [`A weather change on booking ${r.code} owes the guest ${amount} back under the terms.`, 'An owner or admin sends it from the booking\'s page, with two-step sign-in:', `${s.base}/admin/${r.slug}/bookings/${r.code}`, '', brandSignOff(s.brand)].join('\n') }, `change-refund-due-${r.id}`, true))
    if (sent.tried) out.push(`${r.code}: refund due, email ${sent.tried}`)
    if (sent.state === 'gave_up' && !await raiseUntold(`refund_due:${r.id}`, r.code, `A weather change owes the guest ${amount} back, and the host's staff couldn't be told: the email couldn't be sent for a day. An owner or admin sends it from the booking's page, with two-step sign-in.`, r.back_pesewas)) continue
    await toldOnceSettled(r.id, 'refund_due', sent)
  }
  // Bank transfers a cheaper change leaves above the total. Marked once the alert is on record, so a stop or a failure in between only looks again
  const byBank = (await db.execute(sql`
    select c.id, b.code from weather_change c join booking b on b.id = c.booking_id
    where c.status = 'applied' and c.difference_pesewas < 0 and b.on_credit_at is not null and c.told->'bank_due' is null
      and exists (select 1 from bank_transfer t where t.booking_id = b.id and t.status = 'received')
    order by c.applied_at limit 50`)).rows as Array<{ id: string, code: string }>
  for (const r of byBank) {
    if (!await settleStayOver(r.code)) continue
    await db.execute(sql`update weather_change set told = told || '{"bank_due":{"looked":"done"}}'::jsonb where id = ${r.id}::uuid`)
    out.push(`${r.code}: bank transfers looked at`)
  }
  // A payment that bought nothing, left for the host to refund (System → Weather, D268): told once per payment
  const late = (await db.execute(sql`
    select p.id, p.amount_pesewas, c.id as change_id, c.booking_id, c.organization_id, b.code, h.slug from payment p join weather_change c on c.id = p.weather_change_id join booking b on b.id = c.booking_id join organization h on h.id = c.organization_id
    where p.status = 'success' and p.refund_held_at is not null and ${leftToTell(sql`c.told->('late:' || p.id::text)`)}
      -- One person's part still waiting, or on its way back by itself, isn't for a person (#642)
      and (not coalesce(c.parts, '[]'::jsonb) @> jsonb_build_array(jsonb_build_object('paymentId', p.id::text)) or exists (select 1 from payment_refund r where r.payment_id = p.id))
    order by p.paid_at limit 200`)).rows as Array<{ id: string, amount_pesewas: number, change_id: string, booking_id: string, organization_id: string, code: string, slug: string }>
  for (const r of late) {
    const amount = `GH₵${(r.amount_pesewas / 100).toFixed(2)}`
    const sent = await emailOnce({ bookingId: r.booking_id, code: r.code, audience: 'staff', kind: 'late_payment_due', subject: r.id }, () => emailOwners(r.organization_id, { subject: `Refund a payment of ${amount} (${r.code})`, text: [`A payment of ${amount} on booking ${r.code} paid for a weather change that had ended or was already paid, so it bought nothing.`, 'System → Weather leaves it for an owner or admin to refund in full from the booking\'s page, with two-step sign-in:', `${s.base}/admin/${r.slug}/bookings/${r.code}`, '', brandSignOff(s.brand)].join('\n') }, `change-late-${r.id}`, true))
    if (sent.tried) out.push(`${r.code}: payment to refund, email ${sent.tried}`)
    // A day of refusals isn't raised again here: the payment was, as it came in (`change_late`, D268)
    await toldOnceSettled(r.change_id, `late:${r.id}`, sent)
  }
  return out
}

/* --------------------------------------------------------------- the views */

export interface ChangeView {
  id: string
  kind: ChangeKind
  status: string
  endedReason: string | null
  toDate: string
  toTime: string
  extraNight: boolean
  swapLabel: string | null
  /** The stop, or one more night, takes another number than was booked (#828, D359) */
  count: Count | null
  nightCount: Count | null
  /** The stays that get the night, when the group is in several (#914) */
  nightsAt: string[] | null
  differencePesewas: number
  payPesewas: number
  backPesewas: number
  holdUntil: string | null
  refundSent: boolean
  /** A booking paid in shares (#642, D288): money back goes to each payer */
  shared: boolean
  /** Each pays their part: the booker's own, how many are in and what is still open. No names or anyone else's amount: every payer's receipt links to this page (D217, #624) */
  group: { yourPesewas: number, youPaid: boolean, restPesewas: number, paid: number, of: number } | null
  /** The other stops that move with it (#1008, D463) */
  also: Array<{ label: string, time: string, count: Count | null }> | null
  /** On one of those: the stop whose card has the whole change */
  with: string | null
  suppliers: Array<{ name: string, role: string, answer: string | null }>
}

/** Where the parts stand (#642, D288), for the booking page */
const partsView = (parts: WeatherChangePart[]): NonNullable<ChangeView['group']> => {
  const mine = parts.find(p => p.number === 1)
  return {
    yourPesewas: mine?.payPesewas ?? 0,
    youPaid: !mine || !!mine.paymentId,
    restPesewas: parts.filter(p => !p.paymentId).reduce((n, p) => n + p.payPesewas, 0),
    paid: parts.filter(p => p.paymentId).length,
    of: parts.length
  }
}

/**
 * A group's weather changes (#642, D288), for its shared plan: those being
 * paid in parts, with each payer's part by their number and the deadline, and
 * those that went ahead, so everyone knows the day has changed.
 */
export async function groupChanges(bookingId: string) {
  const rows = await getAdminDB().select({ c: weatherChange, label: bookingLine.label }).from(weatherChange).innerJoin(bookingLine, eq(bookingLine.id, weatherChange.lineId))
    .where(and(eq(weatherChange.bookingId, bookingId), sql`(${weatherChange.status} = 'applied' or (${weatherChange.status} = 'held' and ${weatherChange.parts} is not null and ${weatherChange.holdUntil} > now()))`)).orderBy(asc(weatherChange.askedAt))
  return rows.map(({ c, label }) => ({ id: c.id, words: changeWords(summaryOf(c, label)), applied: c.status === 'applied', holdUntil: c.status === 'held' ? c.holdUntil!.toISOString() : null, parts: (c.status === 'held' ? c.parts! : []).map(p => ({ number: p.number, payPesewas: p.payPesewas, paid: !!p.paymentId })) }))
}

/** The latest change of each stop of a booking, for the guest's page (no ids of partners, no rates) */
export async function changesForBooking(bookingId: string): Promise<Map<string, ChangeView>> {
  const rows = await getAdminDB().select({ c: weatherChange, label: bookingLine.label }).from(weatherChange).innerJoin(bookingLine, eq(bookingLine.id, weatherChange.lineId)).where(eq(weatherChange.bookingId, bookingId)).orderBy(desc(weatherChange.askedAt))
  const out = new Map<string, ChangeView>()
  for (const { c, label } of rows) {
    const view: ChangeView = {
      id: c.id, kind: c.kind as ChangeKind, status: c.status, endedReason: endedWhy(c), toDate: c.toDate, toTime: c.toTime, extraNight: c.extraNight, swapLabel: c.swapLabel, ...countsOf(c.priced),
      differencePesewas: c.differencePesewas, payPesewas: c.payPesewas, backPesewas: c.backPesewas, holdUntil: c.holdUntil?.toISOString() ?? null, refundSent: !!c.refundSentAt,
      shared: c.backs != null || c.parts != null,
      group: c.parts ? partsView(c.parts) : null,
      with: null,
      suppliers: c.suppliers.map(s => ({ name: s.name, role: s.role, answer: s.answer }))
    }
    if (!out.has(c.lineId)) out.set(c.lineId, view)
    for (const a of alsoIn(c)) if (!out.has(a.lineId)) out.set(a.lineId, { ...view, toTime: a.time, count: a.count, also: null, with: label })
  }
  return out
}

/** Partner screens: changes waiting for this partner's answer, before their day; a surprise says so (D180) */
export async function partnerChanges(partnerId: string) {
  const rows = (await getAdminDB().execute(sql`
    select c.id, b.code, l.label, c.kind, c.from_date::text as "fromDate", c.from_time as "fromTime", c.to_date::text as "toDate", c.to_time as "toTime", c.extra_night as "extraNight", c.swap_label as "swapLabel", c.priced, coalesce(l.guests, b.guests)::int as people, c.suppliers,
      exists (select 1 from group_plan gp where gp.id = b.group_plan_id and gp.surprise is not null) as surprise
    from weather_change c join booking b on b.id = c.booking_id join booking_line l on l.id = c.line_id
    where c.status = 'asked' and b.organization_id <> ${partnerId}::uuid and b.status in ('confirmed', 'balance_due', 'paid') and least(c.from_date, c.to_date) > current_date
      and exists (select 1 from jsonb_array_elements(c.suppliers) s where s->>'organizationId' = ${partnerId} and s->>'answer' is null)
    order by c.to_date, c.to_time`)).rows as Array<{ id: string, code: string, label: string, kind: ChangeKind, fromDate: string, fromTime: string, toDate: string, toTime: string, extraNight: boolean, swapLabel: string | null, priced: PricedChange, people: number, suppliers: WeatherChangeSupplier[], surprise: boolean }>
  return rows.map(r => ({
    id: r.id, code: r.code, surprise: r.surprise,
    roles: r.suppliers.filter(s => s.organizationId === partnerId).map(s => s.role),
    words: changeWords(toldTo({ kind: r.kind, label: r.label, fromDate: r.fromDate, fromTime: r.fromTime, toDate: r.toDate, toTime: r.toTime, extraNight: r.extraNight, swapLabel: r.swapLabel, ...countsOf(r.priced) }, r.priced, partnerId, r.people)),
    others: names(r.suppliers.filter(s => s.organizationId !== partnerId).map(s => s.name))
  }))
}

/** Staff on the booking's page: every change of the booking, with who answered and what money is owed back */
export async function staffChanges(bookingId: string) {
  const rows = await getAdminDB().select().from(weatherChange).where(eq(weatherChange.bookingId, bookingId)).orderBy(desc(weatherChange.askedAt))
  const stops = new Map((await getAdminDB().select({ id: bookingLine.id, label: bookingLine.label, people: sql<number>`coalesce(${bookingLine.guests}, ${booking.guests})::int` }).from(bookingLine).innerJoin(booking, eq(booking.id, bookingLine.bookingId)).where(eq(bookingLine.bookingId, bookingId))).map(l => [l.id, l]))
  // Payments for a change that bought nothing and wait for a person to refund them (System → Weather, D268)
  const pays = await getAdminDB().select().from(payment).where(eq(payment.bookingId, bookingId))
  const refs = await getAdminDB().select().from(paymentRefund).where(eq(paymentRefund.bookingId, bookingId))
  const refused = new Set(refs.map(r => r.paymentId))
  // What the button would really send: each part under GH₵1 is rounded up, or can't go (#981, D390)
  const sends = new Map(await Promise.all(rows.filter(c => c.status === 'applied' && c.backPesewas > 0 && !c.refundSentAt).map(async (c) => {
    const plan = await sendPlan(getAdminDB(), backParts(c, pays, refs), pays, refs)
    return [c.id, { sendsPesewas: plan.sendsPesewas, byHandPesewas: plan.parts.reduce((n, x) => n + (x.tooSmall ? x.amountPesewas : 0), 0) }] as const
  })))
  // One person's part still waiting for the others, or going back by itself, isn't for a person to refund (#642)
  const byItself = (c: ChangeRow, id: string) => !!c.parts?.some(x => x.paymentId === id) && !refused.has(id)
  const toRefund = (c: ChangeRow) => pays.filter(p => p.weatherChangeId === c.id && p.status === 'success' && p.refundHeldAt && !byItself(c, p.id)).map(p => ({ id: p.id, reference: p.reference, amountPesewas: p.amountPesewas }))
  return rows.map(c => ({
    paymentsToRefund: toRefund(c),
    id: c.id, kind: c.kind, status: c.status, endedReason: endedWhy(c),
    // With how many a swap is for, since staff ask whoever can't answer here (#900)
    words: changeWords({ ...summaryOf(c, stops.get(c.lineId)?.label ?? ''), swapFor: swapForOf(c.priced as PricedChange, stops.get(c.lineId)?.people ?? 0) }),
    differencePesewas: c.differencePesewas, payPesewas: c.payPesewas, backPesewas: c.backPesewas, holdUntil: c.holdUntil?.toISOString() ?? null,
    /** Each pays their part (#642, D288): how many parts are in */
    parts: c.parts ? { paid: c.parts.filter(p => p.paymentId).length, of: c.parts.length } : null,
    /** Money back goes to each payer (#642, D288) */
    shared: c.backs != null,
    /** What the refund really sends, and what of it a person pays (#981, D390); null once sent */
    sends: sends.get(c.id) ?? null,
    refundSentAt: c.refundSentAt?.toISOString() ?? null, askedAt: c.askedAt.toISOString(),
    suppliers: c.suppliers.map(s => ({ organizationId: s.organizationId, name: s.name, role: s.role, answer: s.answer, by: s.by }))
  }))
}
