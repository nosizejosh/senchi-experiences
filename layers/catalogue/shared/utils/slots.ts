/**
 * Slots from schedule rules (#34, TRD Availability): what each day of the
 * next 120 should hold for a product. Pure and unit-tested
 * (tests/unit/catalogue/slots.test.ts); `syncSlots` writes the result.
 *
 * - A day gets a slot for each start time of the rules in force that weekday
 *   (valid from and to); a rule with no start times makes one all-day slot
 *   (start time '').
 * - Capacity is the rule's places, or the exception's for that day.
 * - A closed exception keeps the slots but marks them closed, so a hold or
 *   booking on them is never lost and new ones are refused.
 * - Two rules can't cover the same weekday on overlapping dates (#178); if
 *   seasonal rules ever meet, the larger capacity wins, as in the quote engine.
 */
import { addDaysIso, weekday } from './quote'

export interface SlotRule {
  daysOfWeek: number[]
  startTimes: string[]
  capacityPerSlot: number
  validFrom: string
  validTo: string | null
}
export interface SlotException {
  onDate: string
  closed: boolean
  capacity: number | null
}
export interface SlotPlan {
  onDate: string
  /** 'HH:MM', or '' for all day */
  startTime: string
  capacity: number
  closed: boolean
}

/** Slots from `from` for `days` days: the nightly run asks for `slotDays` (System → Bookings, #657; 120 by default), a booking for one day */
export function slotsFor(rules: SlotRule[], exceptions: SlotException[], from: string, days: number): SlotPlan[] {
  const out: SlotPlan[] = []
  for (let i = 0; i < days; i++) {
    const date = addDaysIso(from, i)
    const day = weekday(date)
    const inForce = rules.filter(r => r.daysOfWeek.includes(day) && r.validFrom <= date && (!r.validTo || r.validTo >= date))
    if (!inForce.length) continue
    const ex = exceptions.find(e => e.onDate === date)
    const byTime = new Map<string, number>()
    for (const r of inForce) {
      for (const t of r.startTimes.length ? r.startTimes : ['']) byTime.set(t, Math.max(byTime.get(t) ?? 0, r.capacityPerSlot))
    }
    for (const [startTime, places] of [...byTime.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      out.push({
        onDate: date,
        startTime,
        capacity: ex && !ex.closed && ex.capacity != null ? ex.capacity : places,
        closed: !!ex?.closed
      })
    }
  }
  return out
}

/** The slot rows already there, as the sync compares them */
export interface SlotHave extends SlotPlan {
  id: string
  held: number
  booked: number
}

/**
 * What to change so the slots match the plan: insert the new ones, update
 * capacity or closed where they differ, delete leftovers nobody holds or has
 * booked, and close leftovers that have holds or bookings.
 */
export function slotChanges(plan: SlotPlan[], have: SlotHave[]) {
  const key = (s: { onDate: string, startTime: string }) => `${s.onDate} ${s.startTime}`
  const existing = new Map(have.map(h => [key(h), h]))
  const wanted = new Set(plan.map(key))
  const insert: SlotPlan[] = []
  const update: Array<{ id: string, capacity: number, closed: boolean }> = []
  for (const p of plan) {
    const h = existing.get(key(p))
    if (!h) insert.push(p)
    else if (h.capacity !== p.capacity || h.closed !== p.closed) update.push({ id: h.id, capacity: p.capacity, closed: p.closed })
  }
  const remove: string[] = []
  const close: string[] = []
  for (const h of have) {
    if (wanted.has(key(h))) continue
    if (h.held === 0 && h.booked === 0) remove.push(h.id)
    else if (!h.closed) close.push(h.id)
  }
  return { insert, update, remove, close }
}
