import type { Quote } from '../../../catalogue/shared/utils/quote'
import { cedisText } from '../../shared/utils/concierge'

/**
 * A quote in the words a model reads (D249): amounts already written as GH₵,
 * so it copies them. Apart from the tools, with no database, so the desks'
 * test sets (`tests/ai/`) give a model exactly what the site does.
 */
export const AVAILABILITY_WORDS: Record<string, string> = { open: 'open', on_request: 'on request (the partner confirms)', closed: 'closed that day', full: 'full that day', too_short: 'needs more nights' }
export const SOLD_OUT = 'sold out that day'

export const short = (s: unknown, n = 240) => (typeof s === 'string' ? (s.length > n ? `${s.slice(0, n - 1)}…` : s) : null)

/** As much of a planned day as a model is told */
export interface PricedForModel {
  theme: { slug: string }
  policy: { wording?: { cancellation?: string | null } | null } | null
  quote: Quote
  hostPrices: boolean
  quoteAboveGuests: number
}

/** A priced day, in words and GH₵, for the model */
export function quoteForModel(d: PricedForModel) {
  const q = d.quote
  return {
    occasion: d.theme.slug,
    date: q.date,
    guests: q.guests,
    ...(q.nights && q.lines.some(l => l.kind === 'stay_night') ? { nights: q.nights } : {}),
    stops: q.lines.map(l => ({
      product: l.product,
      name: l.label,
      ...(l.day ? { day: l.day, date: l.date } : {}),
      for: l.unitLabel,
      price: cedisText(l.amountPesewas) ?? 'to confirm',
      availability: l.soldOut ? SOLD_OUT : AVAILABILITY_WORDS[l.availability] ?? l.availability,
      ...(l.startTimes.length ? { startTimes: l.startTimes } : {}),
      ...(l.fullTimes && l.availability !== 'full' ? { timesWithoutRoom: l.fullTimes } : {}),
      ...(l.note ? { note: l.note } : {})
    })),
    total: cedisText(q.totalPesewas) ?? `${cedisText(q.pricedTotalPesewas) ?? 'GH₵0'} so far, some prices to confirm`,
    ...(q.perPersonPesewas != null ? { perPerson: cedisText(q.perPersonPesewas) } : {}),
    ...(q.depositPesewas != null ? { payNow: cedisText(q.depositPesewas) } : {}),
    ...(q.balancePesewas ? { balance: cedisText(q.balancePesewas), balanceDue: q.balanceDueDate } : {}),
    hostPricesIt: d.hostPrices,
    ...(d.hostPrices && q.guests > d.quoteAboveGuests ? { whyHostPricesIt: `groups over ${d.quoteAboveGuests} are priced by the host` } : {}),
    canBook: q.bookable,
    cancellation: short(d.policy?.wording?.cancellation, 400)
  }
}
