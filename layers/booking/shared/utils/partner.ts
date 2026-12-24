/**
 * Partner answers (#38, D8, D80). Pure and unit-tested
 * (tests/unit/booking/partner.test.ts).
 */

import { PARTNER_ANSWER_DEFAULTS, type PartnerAnswerRules } from './partnerAnswerRules'

const HOUR = 3_600_000

/**
 * When a partner must answer an ask made at `askedAt`, under the host's
 * window (#658: Settings → Booking rules, else System → Bookings, with the
 * partner's own hours when its agreement has them, #677; D8's by default: "4 hours between 7am and 8pm, otherwise by 10am the next day").
 * An ask in the day gets `answerHours`, unless those would run past the
 * closing hour, when it gets until `nextMorningHour` the next morning; an ask
 * before the opening hour gets until that morning's `nextMorningHour`. Accra
 * is GMT all year. A partner is never expected to answer at night.
 */
export function partnerDeadline(askedAt: Date, w: PartnerAnswerRules = PARTNER_ANSWER_DEFAULTS): Date {
  const t = askedAt.getTime()
  const day = Date.UTC(askedAt.getUTCFullYear(), askedAt.getUTCMonth(), askedAt.getUTCDate())
  const hour = askedAt.getUTCHours() + askedAt.getUTCMinutes() / 60 + askedAt.getUTCSeconds() / 3600
  if (hour < w.openHour) return new Date(day + w.nextMorningHour * HOUR)
  if (t + w.answerHours * HOUR <= day + w.closeHour * HOUR) return new Date(t + w.answerHours * HOUR)
  // The next morning: a day on
  return new Date(day + 24 * HOUR + w.nextMorningHour * HOUR)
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
