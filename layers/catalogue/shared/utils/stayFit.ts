/**
 * Who a stay suits, as the back office edits it (#208, D263): the occasions,
 * the feel, the price band, the `together` key for units at one place, and
 * how many it suits when fewer than it sleeps. Pure and unit-tested
 * (tests/unit/catalogue/stay-fit.test.ts); the product PATCH route checks
 * the occasions against the themes before saving.
 *
 * What the planner does with it is staySuggest.ts (D46 to D48).
 */
import type { StayBand, StayFeel, StayFit } from './staySuggest'

export const STAY_FEELS: Array<{ value: StayFeel, label: string }> = [
  { value: 'quiet', label: 'Quiet' }, { value: 'lively', label: 'Lively' }, { value: 'romantic', label: 'Romantic' },
  { value: 'family', label: 'Family' }, { value: 'group', label: 'Group' }, { value: 'solo', label: 'Solo' }, { value: 'work', label: 'Work' }
]
export const STAY_BANDS: Array<{ value: StayBand, label: string }> = [
  { value: 'light', label: 'Light' }, { value: 'middle', label: 'Middle' }, { value: 'treat', label: 'A treat' }
]
/** A together key: lower case letters, digits and dashes, like the seeds' `senchi-retreat` */
export const TOGETHER_KEY = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/

export interface StayFitInput {
  suits?: unknown
  feel?: unknown
  band?: unknown
  together?: unknown
  comfortableFor?: unknown
}

/**
 * Checks a fit from the form. `occasions` is every theme slug a stay may
 * suit; `sleeps` is the stay's max guests (null when unset). Returns the fit
 * to store, with empty parts left out, so `{}` means "set on purpose, suits
 * nothing in particular" (the seed fills only a null fit), or the first
 * problem in words.
 */
export function cleanStayFit(input: StayFitInput, occasions: readonly string[], sleeps: number | null): { fit: StayFit } | { error: string } {
  const fit: StayFit = {}
  const list = (v: unknown) => (v == null ? [] : Array.isArray(v) ? v : null)

  const suits = list(input.suits)
  if (!suits || suits.some(s => typeof s !== 'string')) return { error: 'Occasions must be a list' }
  const unknown = (suits as string[]).filter(s => !occasions.includes(s))
  if (unknown.length) return { error: `No occasion called ${unknown[0]}` }
  if (suits.length) fit.suits = [...new Set(suits as string[])].sort()

  const feel = list(input.feel)
  const feels = STAY_FEELS.map(f => f.value) as string[]
  if (!feel || feel.some(s => typeof s !== 'string' || !feels.includes(s))) return { error: `Feel is one or more of ${feels.join(', ')}` }
  if (feel.length) fit.feel = feels.filter(f => feel.includes(f)) as StayFeel[]

  if (input.band != null && input.band !== '') {
    if (!STAY_BANDS.some(b => b.value === input.band)) return { error: 'The price band is light, middle or a treat, or left for the price to decide' }
    fit.band = input.band as StayBand
  }

  if (input.together != null && input.together !== '') {
    const key = typeof input.together === 'string' ? input.together.trim().toLowerCase() : ''
    if (!TOGETHER_KEY.test(key)) return { error: 'The booked-together key is 1 to 40 lower-case letters, digits and dashes, like senchi-retreat' }
    fit.together = key
  }

  if (input.comfortableFor != null && input.comfortableFor !== '') {
    const n = input.comfortableFor
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) return { error: 'Best for is a whole number of guests, 1 or more' }
    // With no Max guests there is nothing to be fewer than, so it's left out (not refused: the box is locked then)
    if (sleeps != null && n > sleeps) return { error: `Best for can't be more than it sleeps (${sleeps})` }
    // Best for as many as it sleeps says nothing: leave it out
    if (sleeps != null && n < sleeps) fit.comfortableFor = n
  }
  return { fit }
}
