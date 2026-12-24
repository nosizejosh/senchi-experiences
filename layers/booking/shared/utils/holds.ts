/**
 * What a booking holds, and where (#35, TRD Availability). Pure and
 * unit-tested (tests/unit/booking/holds.test.ts); `submitBooking()` feeds it
 * the quote and the locked slot rows.
 *
 * - A stop with a schedule holds space on its slots: one slot for a
 *   departure, one per night for a stay (from its own day to the day you
 *   leave). A stop with no schedule holds nothing; the partner confirms the
 *   date (on request).
 * - How much it holds follows the quote engine's own count (D39): people for
 *   per-person stops, rooms for stays, groups or cars otherwise.
 * - Free space on a slot is capacity − booked − active unexpired holds. A
 *   closed slot has none.
 * - A stay's night also counts what the rooms sharing its space have sold or
 *   hold (#274, D314, staySpace.ts).
 */
import { addDaysIso, type Quote, type QuoteStop } from '../../../catalogue/shared/utils/quote'
import { emptySpace, takeNights, takenOn, type StaySpace } from './staySpace'

/**
 * The products a new booking would hold places on where its contact (a phone
 * or an email) already has `cap` bookings holding places, waiting to be paid
 * (#496, D230; `live`: bookings per product slug). Empty when it may go
 * ahead. Each product counts once, however many slots (a stay's nights) it
 * holds. A guest who starts over still gets through; a loop that books again
 * and again for the same contact (a buggy agent) stops at the cap, a setting
 * (`holdsPerContact`, System → Bookings, #657). How long a hold lasts is
 * `holdMinutes` there too. A caller who makes up a new contact each time is
 * held only by the address limits (D172).
 */
export function overHoldCap(needs: HoldNeed[], live: Record<string, number>, cap: number): string[] {
  return [...new Set(needs.map(n => n.product))].filter(p => (live[p] ?? 0) >= cap)
}

export interface HoldNeed {
  /** Index into the quote's lines */
  line: number
  product: string
  /** One date for a departure; each night for a stay */
  dates: string[]
  /** 'HH:MM' asked for; null to take the first departure that day with room; '' for all-day slots */
  startTime: string | null
  /** Places (or rooms, groups, cars) on each of those slots */
  quantity: number
}

/**
 * The holds a quote needs. `scheduled` says which products have schedule
 * rules (slots); `times` the departure the guest picked per product.
 * Lines with no units (to confirm) or no schedule hold nothing.
 */
export function holdNeeds(quote: Quote, stops: QuoteStop[], scheduled: Set<string>, times: Record<string, string> = {}): HoldNeed[] {
  const out: HoldNeed[] = []
  quote.lines.forEach((line, i) => {
    const stop = stops.find(s => s.product === line.product)
    if (!stop || !stop.priceBasis || !scheduled.has(line.product) || line.units == null) return
    // A flight riding in another's cars holds none of its own (#737)
    if (line.units === 0) return
    if (stop.priceBasis === 'night') {
      const share = stop.guests ? Math.min(Math.max(1, Math.floor(stop.guests)), quote.guests) : quote.guests
      const rooms = stop.maxGuests ? Math.ceil(share / stop.maxGuests) : 1
      const nights = Math.max(1, quote.nights - line.day)
      // A stay has one slot a night, at its check-in time if the rule gives one
      out.push({ line: i, product: line.product, dates: Array.from({ length: nights }, (_, n) => addDaysIso(line.date, n)), startTime: line.startTimes[0] ?? '', quantity: rooms })
      return
    }
    // Every departure that day, those that are full too (#734): a guest who picked one is told it's gone, never put on another
    const all = [...new Set([...line.startTimes, ...(line.fullTimes ?? [])])]
    const asked = times[line.product]
    const startTime = !all.length ? '' : asked && all.includes(asked) ? asked : all.length === 1 ? all[0]! : null
    out.push({ line: i, product: line.product, dates: [line.date], startTime, quantity: line.units })
  })
  return out
}

export interface LockedSlot {
  id: string
  productId: string
  onDate: string
  startTime: string
  capacity: number
  booked: number
  closed: boolean
  /** Quantity of active holds that haven't expired */
  heldLive: number
}

export const freeSpace = (s: Pick<LockedSlot, 'capacity' | 'booked' | 'heldLive' | 'closed'>) => s.closed ? 0 : Math.max(0, s.capacity - s.booked - s.heldLive)

/**
 * Places each need on slots, or names the products that don't fit.
 * `slots` are the locked rows for the products (keyed by product id via
 * `productIds`). Works on a copy of the free space, so two needs on one slot
 * (never in one booking today) still can't oversell. `space` is what's taken
 * on the stays' nights with the rooms that share them (#274): a stay in it
 * counts that instead of its own slot, and each room placed counts for the
 * next, so a whole and its own part never both fit.
 */
export function allocate(needs: HoldNeed[], productIds: Map<string, string>, slots: LockedSlot[], space: StaySpace = emptySpace()):
  { ok: true, holds: Array<{ line: number, slotId: string, quantity: number, startTime: string }> } | { ok: false, full: string[] } {
  const own = new Map(slots.map(s => [s.id, freeSpace(s)]))
  const freeOf = (s: LockedSlot) => !space.kin.has(s.productId) ? own.get(s.id) ?? 0 : s.closed ? 0 : Math.max(0, s.capacity - takenOn(space, s.productId, s.onDate))
  const holds: Array<{ line: number, slotId: string, quantity: number, startTime: string }> = []
  const full: string[] = []
  for (const need of needs) {
    const pid = productIds.get(need.product)
    const mine = slots.filter(s => s.productId === pid)
    const taken: typeof holds = []
    let ok = true
    if (need.startTime === null) {
      // Any departure that day with room for the whole need, earliest first
      const day = need.dates[0]!
      const pick = mine.filter(s => s.onDate === day).sort((a, b) => a.startTime.localeCompare(b.startTime)).find(s => freeOf(s) >= need.quantity)
      if (pick) taken.push({ line: need.line, slotId: pick.id, quantity: need.quantity, startTime: pick.startTime })
      else ok = false
    }
    else {
      for (const d of need.dates) {
        const s = mine.find(x => x.onDate === d && x.startTime === need.startTime)
        if (!s || freeOf(s) < need.quantity) {
          ok = false
          break
        }
        taken.push({ line: need.line, slotId: s.id, quantity: need.quantity, startTime: s.startTime })
      }
    }
    if (!ok) {
      full.push(need.product)
      continue
    }
    for (const h of taken) own.set(h.slotId, own.get(h.slotId)! - h.quantity)
    if (pid && space.kin.has(pid)) space = takeNights(space, pid, need.dates, need.quantity)
    holds.push(...taken)
  }
  return full.length ? { ok: false, full } : { ok: true, holds }
}

/**
 * Where a submitted booking starts (TRD booking states): `requested` when it
 * needs a quote first (the occasion books by quote, the group is larger than
 * `quoteAbove` (D5, D81; 10 by default; the host's own, #674), or a stop
 * has no price yet), otherwise `awaiting_payment` with its holds.
 */
export function startingStatus(quote: Pick<Quote, 'totalPesewas' | 'guests'>, themeBookingMode: string | null, quoteAbove: number): 'requested' | 'awaiting_payment' {
  return themeBookingMode === 'quote' || quote.totalPesewas == null || quote.guests > quoteAbove ? 'requested' : 'awaiting_payment'
}

/** A line's status at submit: priced lines a partner must accept are requested; unpriced ones wait for a price */
export function lineStatus(line: { amountPesewas: number | null, availability: string }, bookingMode: string): 'held' | 'requested' | 'to_price' {
  if (line.amountPesewas == null) return 'to_price'
  return bookingMode === 'instant' && line.availability === 'open' ? 'held' : 'requested'
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** A booking code like SNCH-7KQ2MD from random bytes (no 0, O, 1 or I, so it reads aloud) */
export function bookingCode(bytes: Uint8Array, prefix = 'SNCH'): string {
  let s = ''
  for (let i = 0; i < 6; i++) s += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length]
  return `${prefix}-${s}`
}

export const isBookingCode = (s: string) => /^[A-Z]{2,6}-[A-HJ-NP-Z2-9]{6}$/.test(s)
