import { formatDate } from './intlFormat'

/**
 * Offer codes (#275, D100): the launch code takes a fixed amount off an
 * occasion's total for the first bookings that use it. Pure, so the quote,
 * booking submit and the tests use the same rule. Which occasions qualify,
 * how much and how many come from the `promo_code` row (seeds/promo-codes.json),
 * never from the request.
 */
export interface PromoRule {
  code: string
  label: string
  /** Pesewas off, by occasion (theme slug); an occasion not listed doesn't qualify */
  amounts: Record<string, number>
  /** The day's total before the code, in pesewas, below which it doesn't apply, by occasion (#445, D126); none when missing */
  minSpend?: Record<string, number> | null
  maxUses: number
  startsOn: string | null
  endsOn: string | null
  active: boolean
}

export type PromoRefusal = 'unknown' | 'not_this_occasion' | 'not_yet' | 'ended' | 'used_up' | 'below_minimum' | 'no_room' | 'other_dates'

export type PromoOutcome =
  | { ok: true, code: string, label: string, amountPesewas: number, left: number | null, minSpendPesewas: number | null, affiliateId?: string, /** A founding guest's invitation (#65): a percent of the host's own rooms, worked out from the priced day */ founding?: { percentOff: number, hostIds: string[] | null, asks: string } }
  | { ok: false, code: string, reason: PromoRefusal, minSpendPesewas?: number, /** The arrivals it is for, when that's why */ dates?: { from: string, to: string } }

/** As a guest types it, the way it is stored: upper case, no spaces or dashes. '' when it can't be a code */
export function normaliseCode(raw: unknown): string {
  const s = String(raw ?? '').trim().toUpperCase().replace(/[\s-]/g, '')
  return /^[A-Z0-9]{3,24}$/.test(s) ? s : ''
}

/**
 * Whether a code takes money off this occasion today, and how much. `uses`
 * is how many live or completed bookings already carry it. Days are Ghana
 * dates (YYYY-MM-DD); a code counts from its first day to its last, both
 * included. An inactive code reads as unknown, so a withdrawn code says
 * nothing about itself.
 */
export function promoOutcome(rule: PromoRule | null | undefined, o: { code: string, theme: string, today: string, uses: number }): PromoOutcome {
  if (!rule || !rule.active) return { ok: false, code: o.code, reason: 'unknown' }
  if (rule.startsOn && o.today < rule.startsOn) return { ok: false, code: rule.code, reason: 'not_yet' }
  if (rule.endsOn && o.today > rule.endsOn) return { ok: false, code: rule.code, reason: 'ended' }
  const amount = rule.amounts[o.theme]
  if (!Number.isInteger(amount) || !amount || amount <= 0) return { ok: false, code: rule.code, reason: 'not_this_occasion' }
  const left = Math.max(0, rule.maxUses - o.uses)
  if (left <= 0) return { ok: false, code: rule.code, reason: 'used_up' }
  const min = rule.minSpend?.[o.theme]
  return { ok: true, code: rule.code, label: rule.label, amountPesewas: amount, left, minSpendPesewas: Number.isInteger(min) && min! > 0 ? min! : null }
}

/**
 * A code that would apply, checked against the day's total before it comes
 * off (#445, D126). A day still to price (no total) is left as it is: nothing
 * comes off it anyway.
 */
export function promoAtTotal(outcome: PromoOutcome, totalBeforePesewas: number | null): PromoOutcome {
  if (!outcome.ok || outcome.minSpendPesewas == null || totalBeforePesewas == null) return outcome
  return totalBeforePesewas >= outcome.minSpendPesewas ? outcome : { ok: false, code: outcome.code, reason: 'below_minimum', minSpendPesewas: outcome.minSpendPesewas }
}

/** Whole cedis as a guest reads them: GH₵1,500, or GH₵1,500.50 */
function cedisWords(pesewas: number): string {
  return `GH₵${(pesewas / 100).toLocaleString('en-GB', { minimumFractionDigits: pesewas % 100 ? 2 : 0, maximumFractionDigits: 2 })}`
}

const dayWords = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

/** What the guest is told when a code doesn't apply */
export function promoMessage(reason: PromoRefusal, minSpendPesewas?: number, dates?: { from: string, to: string }): string {
  switch (reason) {
    case 'unknown': return 'That code isn\'t one I know. Check the spelling?'
    case 'not_this_occasion': return 'That code is for another kind of trip, so it doesn\'t change this one.'
    case 'not_yet': return 'That code doesn\'t start yet.'
    case 'ended': return 'That code has ended.'
    case 'used_up': return 'That code has been used up. The price is without it.'
    case 'no_room': return 'That code takes money off one of our own rooms, and there isn\'t one on this trip.'
    case 'other_dates': return dates ? `That code is for arriving between ${dayWords(dates.from)} and ${dayWords(dates.to)}.` : 'That code is for other dates.'
    case 'below_minimum': return minSpendPesewas
      ? `That code is for trips of ${cedisWords(minSpendPesewas)} or more, so it doesn't change this one.`
      : 'This day is below that code\'s minimum, so it doesn\'t change it.'
  }
}
