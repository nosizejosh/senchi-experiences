/**
 * Keep or skip (#111, D40): which cards are in the deck and in what order,
 * how decisions are kept, and the planner address they become.
 */
import { describe, expect, it } from 'vitest'
import { buildDeck, cleanDeckState, confirmWords, decide, planLink, undecide, undecided, type DeckBundleStop, type DeckOption } from '../../../layers/catalogue/shared/utils/deck'
import { durationWords } from '../../../layers/catalogue/shared/utils/intlFormat'

const bundle: DeckBundleStop[] = [
  { product: 'transfer-accra-return', label: 'Return transfer from Accra', booking: 'instant', kind: 'transfer', partnerName: null, guestPricePesewas: null, priceBasis: null, durationMinutes: null, photo: null },
  { product: 'dodi-island-cruise', label: 'Island cruise', booking: 'instant', kind: 'experience', partnerName: 'Dodi World', guestPricePesewas: 23500, priceBasis: 'per_person', durationMinutes: 300, photo: null },
  { product: 'afrikiko-riverside-lunch', label: 'Riverside lunch', booking: 'instant', kind: 'meal', partnerName: 'Afrikiko Riverfront', guestPricePesewas: 23500, priceBasis: 'per_person', durationMinutes: 90, photo: null }
]
const opt = (slug: string, kind: DeckOption['kind'], extra: Partial<DeckOption> = {}): DeckOption => ({ slug, name: slug, kind, partnerName: 'P', guestPricePesewas: 10000, priceBasis: 'per_person', durationMinutes: 60, bookingMode: 'instant', ...extra })
const options: DeckOption[] = [
  opt('senchi-f2', 'stay_night'),
  opt('afrikiko-celebration-lunch', 'meal'),
  opt('dodi-island-cruise', 'experience', { name: 'Island cruise on the Volta', included: ['Life jackets'], photo: { src: '/c.jpg', alt: 'Boat' }, maxGuests: 40 }),
  opt('resort-day-pass-lunch', 'day_pass', { bookingMode: 'quote' }),
  opt('afrikiko-riverside-lunch', 'meal'),
  opt('photographer', 'add_on'),
  opt('kayak', 'experience')
]

describe('buildDeck', () => {
  const cards = buildDeck({ bundle, options })
  it('starts with the occasion\'s own stops in its order, published first, drafts after', () => {
    expect(cards.slice(0, 3).map(c => [c.slug, c.fromOccasion, c.published])).toEqual([
      ['dodi-island-cruise', true, true],
      ['afrikiko-riverside-lunch', true, true],
      ['transfer-accra-return', true, false]
    ])
  })
  it('fills a published stop from its product: name, photo, what\'s included, group limit', () => {
    expect(cards[0]).toMatchObject({ name: 'Island cruise on the Volta', included: ['Life jackets'], photo: { src: '/c.jpg' }, maxGuests: 40, booking: 'instant' })
  })
  it('then other published things to do by kind, without stays or repeats', () => {
    expect(cards.slice(3).map(c => c.slug)).toEqual(['kayak', 'afrikiko-celebration-lunch', 'resort-day-pass-lunch', 'photographer'])
    expect(cards.some(c => c.kind === 'stay_night')).toBe(false)
  })
  it('keeps an occasion\'s own stay', () => {
    const trip = buildDeck({ bundle: [{ ...bundle[0]!, product: 'lodge-night-breakfast', kind: 'stay_night' }], options })
    expect(trip[0]!.kind).toBe('stay_night')
  })
  it('holds at most ten cards', () => {
    const many = Array.from({ length: 20 }, (_, i) => opt(`x-${i}`, 'experience'))
    expect(buildDeck({ bundle, options: many })).toHaveLength(10)
    // System → Planner's deck size (#661)
    expect(buildDeck({ bundle, options: many, max: 5 })).toHaveLength(5)
  })
})

describe('decisions', () => {
  const cards = buildDeck({ bundle, options })
  it('drops unknown slugs and repeats; kept wins over skipped', () => {
    expect(cleanDeckState({ kept: ['kayak', 'kayak', 'gone'], skipped: ['kayak', 'photographer', 7 as unknown as string] }, cards)).toEqual({ kept: ['kayak'], skipped: ['photographer'] })
    expect(cleanDeckState(null, cards)).toEqual({ kept: [], skipped: [] })
  })
  it('deciding moves a card; undeciding puts it back in the deck in its place', () => {
    let s = decide({ kept: [], skipped: [] }, 'dodi-island-cruise', true)
    s = decide(s, 'transfer-accra-return', false)
    expect(undecided(cards, s)[0]!.slug).toBe('afrikiko-riverside-lunch')
    s = decide(s, 'transfer-accra-return', true)
    expect(s).toEqual({ kept: ['dodi-island-cruise', 'transfer-accra-return'], skipped: [] })
    s = undecide(s, 'dodi-island-cruise')
    expect(undecided(cards, s)[0]!.slug).toBe('dodi-island-cruise')
  })
})

describe('planLink', () => {
  const cards = buildDeck({ bundle, options })
  it('sends kept stops in deck order with the date and group', () => {
    const s = { kept: ['kayak', 'dodi-island-cruise'], skipped: [] }
    expect(planLink('lake-day-out', cards, s, { date: '2027-01-09', guests: 4, nights: 2 })).toBe('/plan/lake-day-out?with=dodi-island-cruise%2Ckayak&date=2027-01-09&guests=4')
  })
  it('sends a kept stay as the stay, with nights', () => {
    const trip = buildDeck({ bundle: [{ ...bundle[0]!, product: 'lodge-night-breakfast', label: 'Lodge', kind: 'stay_night' }], options })
    expect(planLink('romantic-weekend', trip, { kept: ['lodge-night-breakfast', 'kayak'], skipped: [] }, { date: '2027-01-09', guests: 2, nights: 2 }))
      .toBe('/plan/romantic-weekend?stay=lodge-night-breakfast&with=kayak&date=2027-01-09&guests=2&nights=2')
  })
})

describe('words', () => {
  it('durations', () => {
    expect([durationWords(90), durationWords(60), durationWords(300), durationWords(330), durationWords(null)]).toEqual(['90 minutes', '1 hour', '5 hours', '5 hours 30 minutes', null])
  })
  it('how a stop confirms', () => {
    expect(confirmWords({ booking: 'instant', published: true })).toBe('Confirmed when you book.')
    expect(confirmWords({ booking: 'on_request', published: true })).toBe('The partner confirms the date.')
    expect(confirmWords({ booking: 'quote', published: true })).toBe('The partner prices it for your group.')
    expect(confirmWords({ booking: 'instant', published: false })).toMatch(/I'll confirm it/)
  })
})
