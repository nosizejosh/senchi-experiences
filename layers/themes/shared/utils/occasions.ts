/**
 * Occasions by mood, for the v2 home page (#112, D36): "Escaping or
 * celebrating?" Work trips and team days have their own group (#152), and
 * the two events (funeral weekend, homecoming; family celebrations sit under celebrating, #182) are neither and
 * are shown quietly on their own. A slug not listed here is
 * treated as escaping until it is placed.
 *
 * suggestOccasions() is the first, simple step of the conversational
 * planner (#111): it reads what the guest typed or said and suggests up to
 * three occasions by keyword. It never books anything; the guest picks.
 */
export type Mood = 'escaping' | 'celebrating' | 'work' | 'events'

export const OCCASION_MOOD: Record<string, Mood> = {
  'lake-day-out': 'escaping',
  'romantic-weekend': 'escaping',
  'stay-by-the-volta': 'escaping',
  'wellness-reset': 'escaping',
  'anniversary-or-birthday': 'celebrating',
  'graduation': 'celebrating',
  'honeymoon': 'celebrating',
  'business-trip': 'work',
  'team-day-out': 'work',
  'funeral-weekend': 'events',
  'diaspora-homecoming': 'events'
}

export const moodOf = (slug: string): Mood => OCCASION_MOOD[slug] ?? 'escaping'

/**
 * Words that point at each occasion, matched as whole words or word starts.
 * Strong words name the occasion itself (weight 3); weak words only name a
 * setting or a mood (weight 1), so "a 30th by the water" is a birthday, not
 * a lake day.
 */
const KEYWORDS: Record<string, { strong: string[], weak: string[] }> = {
  'lake-day-out': { strong: ['day trip', 'day out', 'cruise', 'boat'], weak: ['lake', 'volta', 'river', 'water', 'island', 'akosombo'] },
  'stay-by-the-volta': { strong: ['stay', 'overnight', 'night', 'lodge', 'hotel', 'sleep over'], weak: ['weekend', 'nights', 'room'] },
  'romantic-weekend': { strong: ['romantic', 'couple', 'getaway', 'two of us', 'date'], weak: ['partner', 'wife', 'husband', 'girlfriend', 'boyfriend', 'weekend'] },
  'business-trip': { strong: ['business', 'work trip', 'conference', 'client'], weak: ['meeting', 'midweek'] },
  'wellness-reset': { strong: ['wellness', 'reset', 'spa', 'massage', 'yoga'], weak: ['rest', 'relax', 'quiet', 'tired', 'switch off'] },
  'anniversary-or-birthday': { strong: ['birthday', 'bday', 'anniversary', 'turning', '30th', '40th', '50th', '60th', '21st'], weak: ['celebrate', 'celebration', 'party'] },
  'graduation': { strong: ['graduation', 'graduate', 'graduated', 'convocation'], weak: ['degree', 'school'] },
  'team-day-out': { strong: ['team', 'colleagues', 'staff', 'corporate', 'offsite', 'away day', 'company'], weak: ['office', 'retreat'] },
  'honeymoon': { strong: ['honeymoon', 'wedding', 'married', 'newlyweds', 'engaged', 'engagement', 'proposal', 'propose'], weak: [] },
  'funeral-weekend': { strong: ['funeral', 'burial', 'memorial', 'one week', 'mourning', 'passed away'], weak: ['family gathering'] },
  'diaspora-homecoming': { strong: ['homecoming', 'diaspora', 'coming home', 'from abroad'], weak: ['visiting ghana', 'from london', 'from the us', 'relatives', 'return'] }
}

const norm = (s: string) => ` ${s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()} `

/**
 * Up to three occasion slugs, best first, from what the guest said. Only slugs in `available`.
 * A tie goes to an occasion that says why the guest is coming (celebrating, events, work) over one
 * that only says what they'll do (escaping): "a boat day for his 40th" is a birthday (#305).
 */
export function suggestOccasions(text: string, available: string[]): string[] {
  const t = norm(text)
  if (t.trim().length < 2) return []
  const scored = available
    .map((slug) => {
      const k = KEYWORDS[slug] ?? { strong: [], weak: [] }
      const hit = (w: string) => t.includes(` ${norm(w).trim()}`)
      const score = k.strong.filter(hit).length * 3 + k.weak.filter(hit).length
      return { slug, score }
    })
    .filter(x => x.score > 0)
  const why = (slug: string) => moodOf(slug) === 'escaping' ? 1 : 0
  return scored.sort((a, b) => b.score - a.score || why(a.slug) - why(b.slug) || available.indexOf(a.slug) - available.indexOf(b.slug)).slice(0, 3).map(x => x.slug)
}

/**
 * Occasions that need a quiet page: no motion, no tilt, no confetti, no
 * upsells (design system, Surfaces: tone by occasion). Their guests are never
 * asked How was it?, by WhatsApp or on the booking page (D372): the words that
 * say "a funeral" are in `RATING_RULES`, `MESSAGE_RULES` and `review_request`.
 */
export const QUIET_OCCASIONS = new Set(['funeral-weekend'])
export const isQuiet = (slug: string) => QUIET_OCCASIONS.has(slug)

export interface PricedStop { guestPricePesewas: number | null, priceBasis: string | null }

/**
 * A price per person for the whole day, shown up front on an occasion page
 * (#112), only when every stop has a published guest price charged per
 * person. Anything per car, group or night depends on the group, so the
 * page shows each stop's own price instead.
 */
export function perPersonTotal(stops: PricedStop[]): number | null {
  if (!stops.length) return null
  if (!stops.every(s => s.guestPricePesewas != null && s.priceBasis === 'per_person')) return null
  return stops.reduce((n, s) => n + (s.guestPricePesewas ?? 0), 0)
}
