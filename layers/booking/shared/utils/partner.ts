/**
 * Partner answers (#38, D8, D80). Pure and unit-tested
 * (tests/unit/booking/partner.test.ts).
 */

const HOUR = 3_600_000
/** Partners answer between 07:00 and 20:00 Accra time (GMT all year) */
const OPEN_HOUR = 7
const CLOSE_HOUR = 20
const NEXT_MORNING_HOUR = 10

/**
 * When a partner must answer an ask made at `askedAt` (D8: "4 hours between
 * 7am and 8pm, otherwise by 10am the next day"). An ask in the day gets 4
 * hours, unless those would run past 20:00, when it gets until 10:00 next
 * morning; an ask between 20:00 and 07:00 gets until the next 10:00. A
 * partner is never expected to answer at night.
 */
export function partnerDeadline(askedAt: Date): Date {
  const t = askedAt.getTime()
  const day = Date.UTC(askedAt.getUTCFullYear(), askedAt.getUTCMonth(), askedAt.getUTCDate())
  const hour = askedAt.getUTCHours() + askedAt.getUTCMinutes() / 60 + askedAt.getUTCSeconds() / 3600
  if (hour < OPEN_HOUR) return new Date(day + NEXT_MORNING_HOUR * HOUR)
  if (hour >= OPEN_HOUR && t + 4 * HOUR <= day + CLOSE_HOUR * HOUR) return new Date(t + 4 * HOUR)
  return new Date(day + 24 * HOUR + NEXT_MORNING_HOUR * HOUR)
}

/**
 * Whether a sale stays instant (D8: "instant sales stop at that daily
 * allotment; beyond it the slot sells on request"). `allotment` is places a
 * day the partner lets us sell without asking; 0 means no daily limit (the
 * product's own capacity is the only limit). Stays don't use it: a lodge's
 * allotment is the slot's capacity (PRD).
 */
export function staysInstant(o: { allotment: number, soldInstantToday: number, quantity: number, priceBasis: string | null }): boolean {
  if (o.priceBasis === 'night' || o.allotment <= 0) return true
  return o.soldInstantToday + o.quantity <= o.allotment
}
