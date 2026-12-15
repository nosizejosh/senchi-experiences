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
  maxUses: number
  startsOn: string | null
  endsOn: string | null
  active: boolean
}

export type PromoRefusal = 'unknown' | 'not_this_occasion' | 'not_yet' | 'ended' | 'used_up'

export type PromoOutcome =
  | { ok: true, code: string, label: string, amountPesewas: number, left: number }
  | { ok: false, code: string, reason: PromoRefusal }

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
  return { ok: true, code: rule.code, label: rule.label, amountPesewas: amount, left }
}

/** What the guest is told when a code doesn't apply */
export function promoMessage(reason: PromoRefusal): string {
  switch (reason) {
    case 'unknown': return 'That code isn\'t one I know. Check the spelling?'
    case 'not_this_occasion': return 'That code is for another kind of trip, so it doesn\'t change this one.'
    case 'not_yet': return 'That code doesn\'t start yet.'
    case 'ended': return 'That code has ended.'
    case 'used_up': return 'That code has been used up. The price is without it.'
  }
}
