import { quickAnswers, rangeKey, rangeWords, type StayRange } from '../../shared/utils/stayNights'
import { parseStayWords } from '../../shared/utils/stayWords'
import { parseStayWish } from '../../shared/utils/planChange'
import type { StayWho } from '../../shared/utils/stayWho'
import { placeSaid, type PlaceSaid } from '../lib/placeSaid'

/** What Tell me read in the guest's words (#1270, D470). `when` is a quick answer by name, or 'days' for a date of their own */
export interface Heard extends PlaceSaid {
  range: StayRange | null
  when: 'this weekend' | 'next weekend' | 'midweek' | 'days' | null
  whenWords: string | null
  feel: 'quiet' | 'lively' | null
  who: StayWho | null
}

/** Imported by the Tell me sheet alone: it brings the towns and the word readers */
export function useHeard(words: () => string) {
  const w = useBookingWords().value
  const { today, earliest, latest } = useBookableDays()
  const o = () => ({ today: today.value, earliest: earliest.value, latest: latest.value, weekend: w.weekendNights, midweek: w.midweekNights })
  const NAMES = { 'this-weekend': 'this weekend', 'next-weekend': 'next weekend', 'midweek': 'midweek' } as const
  /** The nights asked about when they said no day: this weekend, as on the Stays door */
  const usual = computed(() => quickAnswers(o())[0]!.options[0]!)
  const heard = computed<Heard>(() => {
    const place = placeSaid(words())
    const said = parseStayWords(place.rest, o())
      // "A quiet weekend" with no other day is this one
      ?? (/(?<!\p{L})weekend(?!\p{L})/iu.test(place.rest) && !/(?:in|of) \p{L}+/iu.test(place.rest) ? parseStayWords(`this weekend, ${place.rest}`, o()) : null)
    const range = said?.date ? { date: said.date, nights: said.nights ?? 1 } : null
    const quick = range && quickAnswers(o()).find(q => rangeKey(q.options[0]!) === rangeKey(range))
    const when = range ? quick ? NAMES[quick.key] : 'days' as const : null
    return {
      ...place, range, when,
      whenWords: !when ? null : when === 'days' ? rangeWords(range!, 'to') : when[0]!.toUpperCase() + when.slice(1),
      feel: parseStayWish(place.rest).feel ?? null,
      who: said?.adults || said?.children || said?.cot ? { adults: said.adults ?? 2, children: said.children ?? 0, cot: said.cot ?? false } : null
    }
  })
  return { heard, usual }
}
