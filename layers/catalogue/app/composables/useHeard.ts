import { quickAnswers, rangeKey, rangeWords, type StayRange } from '../../shared/utils/stayNights'
import { parseStayWords } from '../../shared/utils/stayWords'
import { parseStayWish } from '../../shared/utils/planChange'
import type { StayWho } from '../../shared/utils/stayWho'
import { placeSaid, type PlaceSaid } from '../lib/placeSaid'
import type { ProvenPlace } from '../lib/ghanaTowns'

/** What Tell me read in the guest's words (#1270, D470). `when` is a quick answer by name, or 'days' for a date of their own */
export interface Heard extends PlaceSaid {
  range: StayRange | null
  when: 'this weekend' | 'next weekend' | 'midweek' | 'days' | null
  whenWords: string | null
  feel: 'quiet' | 'lively' | null
  who: StayWho | null
}
const MONTH = /(?<!\p{L})(?:in|of) (january|february|march|april|may|june|july|august|september|october|november|december)(?!\p{L})/iu

/** Imported by the Tell me sheet alone: it brings the towns and the word readers */
export function useHeard(words: () => string, proven: () => ProvenPlace[] = () => []) {
  const w = useBookingWords().value
  const { today, earliest, latest } = useBookableDays()
  const o = () => ({ today: today.value, earliest: earliest.value, latest: latest.value, weekend: w.weekendNights, midweek: w.midweekNights })
  const NAMES = { 'this-weekend': 'this weekend', 'next-weekend': 'next weekend', 'midweek': 'midweek' } as const
  const rangeOf = (said: ReturnType<typeof parseStayWords>): StayRange | null => said?.date ? { date: said.date, nights: said.nights ?? 1 } : null
  const place = computed(() => placeSaid(words(), { proven: proven() }))
  /** The nights asked about when they said no day: this weekend, as on the Stays door, or the first in the month they said, for as long as they said */
  const usual = computed<StayRange>(() => {
    const { rest } = place.value
    const month = MONTH.exec(rest)?.[1]
    const first = (month && rangeOf(parseStayWords(`a weekend in ${month}`, o()))) || quickAnswers(o())[0]!.options[0]!
    return { date: first.date, nights: parseStayWords(rest, o())?.nights ?? first.nights }
  })
  const usualWords = computed(() => rangeKey(usual.value) === rangeKey(quickAnswers(o())[0]!.options[0]!) ? 'this weekend' : rangeWords(usual.value, 'to'))
  const heard = computed<Heard>(() => {
    const where = place.value
    const read = parseStayWords(where.rest, o())
    const month = MONTH.exec(where.rest)?.[1]
    // "A quiet weekend for four" with no other day is this one; "… in March", that month's first
    const weekend = !read?.date && /(?<!\p{L})weekend(?!\p{L})/iu.test(where.rest) ? parseStayWords(month ? `a weekend in ${month}, ${where.rest.replace(MONTH, '')}` : `this weekend, ${where.rest}`, o()) : null
    const said = weekend?.date ? weekend : read
    const range = rangeOf(said)
    const quick = range && quickAnswers(o()).find(q => rangeKey(q.options[0]!) === rangeKey(range))
    const when = range ? quick ? NAMES[quick.key] : 'days' as const : null
    return {
      ...where, range, when,
      whenWords: !when ? null : when === 'days' ? rangeWords(range!, 'to') : when[0]!.toUpperCase() + when.slice(1),
      feel: parseStayWish(where.rest).feel ?? null,
      who: said?.adults || said?.children || said?.cot ? { adults: said.adults ?? 2, children: said.children ?? 0, cot: said.cot ?? false } : null
    }
  })
  return { heard, usual, usualWords }
}
