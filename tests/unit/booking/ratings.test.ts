import { describe, expect, it } from 'vitest'
import { cleanWords, lastDayOf, namesGuest, RATING_RULES, partnerRating, ratingBrief, ratingsToMove, ratingSummary, ratingWindow, wordsStateAfter } from '../../../layers/booking/shared/utils/ratings'
import { experienceLd } from '../../../layers/catalogue/shared/utils/geo'

/** Ratings from guests who went (#742, D334) */
const rules = RATING_RULES.defaults
const row = (shownStars: number | null, words: string | null = null, wordsState = words ? 'shown' : 'none') => ({ shownStars, words, wordsState })

describe('what a product\'s page may show', () => {
  it('shows nothing until enough have rated it, then the average to one decimal', () => {
    expect(ratingSummary([5, 5, 5, 5].map(n => row(n)), rules)).toBeNull()
    expect(ratingSummary([5, 4, 5, 4, 5].map(n => row(n)), rules)).toEqual({ average: 4.6, count: 5, words: [] })
    expect(ratingSummary([], { minRatings: 0, wordsShown: 6 })).toBeNull()
  })
  it('counts a low rating like any other, and shows only words a person has read', () => {
    const rows = [row(1, 'Late and wet', 'waiting'), row(2, 'Rude', 'private'), row(5, 'The captain waited for us'), row(5), row(5)]
    expect(ratingSummary(rows, rules)).toEqual({ average: 3.6, count: 5, words: ['The captain waited for us'] })
  })
  it('keeps to the number of words System says, and none at 0', () => {
    const rows = Array.from({ length: 9 }, (_, i) => row(5, `Words ${i}`))
    expect(ratingSummary(rows, rules)!.words).toEqual(['Words 0', 'Words 1', 'Words 2', 'Words 3', 'Words 4', 'Words 5'])
    expect(ratingSummary(rows, { ...rules, wordsShown: 0 })!.words).toEqual([])
  })
})

describe('what guests see moves only with several ratings (#1202, D523)', () => {
  const at = (total: number, shown: number, r = rules) => ratingsToMove({ total, shown }, r)
  it('first when enough have rated it, all of them together', () => {
    expect([at(1, 0), at(4, 0), at(5, 0), at(6, 0)]).toEqual([4, 1, 0, 0])
  })
  it('then only once three more bookings have rated it: no number of changes stands in for one', () => {
    expect([at(5, 5), at(6, 5), at(7, 5), at(8, 5)]).toEqual([3, 2, 1, 0])
  })
  it('never for a look that could only be about one or two, whatever System allows', () => {
    const moveBy = RATING_RULES.fields.find(f => f.key === 'moveBy') as { min: number }
    expect([moveBy.min, rules.moveBy]).toEqual([3, 3])
  })
  it('waits for enough ratings where the number needed went up, or one was left out', () => {
    expect([at(6, 6, { ...rules, minRatings: 10 }), at(9, 6, { ...rules, minRatings: 10 }), at(10, 6, { ...rules, minRatings: 10 })]).toEqual([4, 1, 0])
    // Five showed, one was left out: nothing shows, and a new one alone doesn't bring it back
    expect([at(4, 4), at(5, 4), at(7, 4)]).toEqual([3, 2, 0])
  })
  it('a rating not in the figures yet, or changed since, isn\'t given away by them', () => {
    const five = [5, 4, 5, 4, 5].map(n => row(n))
    expect(ratingSummary([row(null), ...five], rules)).toEqual({ average: 4.6, count: 5, words: [] })
    expect(ratingSummary([row(null, 'Wet, and late'), ...five], rules)!.words).toEqual(['Wet, and late'])
  })
})

describe('when a trip can be rated', () => {
  const o = { status: 'paid', lastDay: '2027-03-06', today: '2027-03-07', ask: true, askDays: 1, openDays: 30, askedDays: 7 }
  it('opens the day How was it? asks, and closes after the days System says', () => {
    expect(ratingWindow(o)).toEqual({ open: true, until: '2027-04-05' })
    expect(ratingWindow({ ...o, today: '2027-03-06' }).open).toBe(false)
    expect(ratingWindow({ ...o, askDays: 2 }).open).toBe(false)
    expect(ratingWindow({ ...o, today: '2027-04-05' }).open).toBe(true)
    expect(ratingWindow({ ...o, today: '2027-04-06' }).open).toBe(false)
  })
  it('stays open some days after How was it? goes, whatever the two settings say (#904)', () => {
    // Asked a week after the trip, and rating closes a week after it: the message's button would find nothing the next morning
    const late = { ...o, askDays: 7, openDays: 7 }
    expect(ratingWindow({ ...late, today: '2027-03-13' })).toEqual({ open: true, until: '2027-03-20' })
    expect(ratingWindow({ ...late, today: '2027-03-20' }).open).toBe(true)
    expect(ratingWindow({ ...late, today: '2027-03-21' }).open).toBe(false)
    // Every pair System lets anyone save leaves at least three days
    const [open, asked] = ['openDays', 'askedDays'].map(k => RATING_RULES.fields.find(f => f.key === k) as { min: number })
    for (let askDays = 1; askDays <= 7; askDays++) expect(ratingWindow({ ...o, askDays, openDays: open!.min, askedDays: asked!.min }).until >= `2027-03-${String(9 + askDays).padStart(2, '0')}`, `${askDays}`).toBe(true)
  })
  it('never opens for a trip that didn\'t go ahead, or with How was it? off', () => {
    for (const status of ['requested', 'quoted', 'awaiting_payment', 'awaiting_partner', 'cancelled', 'refunded', 'expired']) expect(ratingWindow({ ...o, status }).open, status).toBe(false)
    expect(ratingWindow({ ...o, ask: false }).open).toBe(false)
  })
  it('counts from the day they leave, or a stop\'s own later day', () => {
    expect(lastDayOf({ onDate: '2027-03-06', nights: null }, ['2027-03-06'])).toBe('2027-03-06')
    expect(lastDayOf({ onDate: '2027-03-06', nights: 2 }, ['2027-03-06', '2027-03-07'])).toBe('2027-03-08')
  })
})

describe('a guest\'s words', () => {
  it('wait to be read when they are new or changed, and keep their answer when they aren\'t', () => {
    expect(wordsStateAfter(null, 'Lovely')).toBe('waiting')
    expect(wordsStateAfter({ words: 'Lovely', state: 'shown' }, 'Lovely')).toBe('shown')
    expect(wordsStateAfter({ words: 'Lovely', state: 'shown' }, 'Lovely, but late')).toBe('waiting')
    expect(wordsStateAfter({ words: 'Rude', state: 'private' }, 'Rude')).toBe('private')
    expect(wordsStateAfter({ words: 'Lovely', state: 'shown' }, null)).toBe('none')
  })
  it('are one tidy line of at most 400 letters', () => {
    expect(cleanWords('  So\n\n good  ')).toBe('So good')
    expect(cleanWords(' \n ')).toBeNull()
    expect(cleanWords('a'.repeat(500))).toHaveLength(400)
  })
  it('are flagged for whoever reads them when a name from the booking is in them', () => {
    expect(namesGuest('Thanks from Ama and Kofi', 'Ama Mensah')).toBe(true)
    expect(namesGuest('Amazing day', 'Ama Mensah')).toBe(false)
    expect(namesGuest('Kwɛku had a great time', 'Kwɛku')).toBe(true)
    expect(namesGuest(null, 'Ama')).toBe(false)
  })
})

describe('structured data', () => {
  const site = { origin: 'https://example.com', appName: 'X', bookingOpen: true, bookingOpensText: '' }
  const e = { slug: 'cruise', name: 'Cruise', description: 'On the Volta', partnerName: 'Dodi World', partnerSlug: 'dodi-world', guestPricePesewas: 41100, durationMinutes: 120, kind: 'experience' }
  const node = (over: object) => experienceLd(site, { ...e, ...over } as Parameters<typeof experienceLd>[1])[0] as Record<string, unknown>
  it('has the page\'s own average and count, and none while there is none', () => {
    expect(node({ rating: { average: 4.6, count: 12, words: ['Secret'] } }).aggregateRating).toEqual({ '@type': 'AggregateRating', 'ratingValue': 4.6, 'ratingCount': 12, 'bestRating': 5, 'worstRating': 1 })
    expect(node({ rating: null })).not.toHaveProperty('aggregateRating')
    expect(node({})).not.toHaveProperty('aggregateRating')
  })
  it('never carries a guest\'s words, or a rating on a trip with no price', () => {
    expect(JSON.stringify(node({ rating: { average: 4.6, count: 12, words: ['Secret'] } }))).not.toContain('Secret')
    expect(node({ guestPricePesewas: null, rating: { average: 4.6, count: 12 } })).not.toHaveProperty('aggregateRating')
  })
})

describe('in lists and for a partner (#774, D464)', () => {
  const r = { minRatings: 5 }
  it('shows the average and the number once enough have rated it, as its page does', () => {
    expect(ratingBrief({ stars: 23, count: 5 }, r)).toEqual({ average: 4.6, count: 5 })
    expect(ratingBrief({ stars: 20, count: 4 }, r)).toBeNull()
    expect(ratingBrief(undefined, r)).toBeNull()
  })
  it('counts a product by how many rated it, not an average of averages', () => {
    expect(partnerRating([{ average: 5, count: 40 }, { average: 3, count: 5 }])).toEqual({ average: 4.8, count: 45 })
    expect(partnerRating([null, { average: 4.6, count: 5 }, undefined])).toEqual({ average: 4.6, count: 5 })
    expect(partnerRating([null, undefined])).toBeNull()
  })
  it('says nothing its products don\'t: the same figures shown give the same rating, whatever the stars were', () => {
    // A thirteenth guest gave 3 or 4: the product shows 4.5 (13) either way, and so must its partner
    const b = ratingBrief({ stars: 23, count: 5 }, r)
    const shown = [58, 59].map(stars => ratingBrief({ stars, count: 13 }, r))
    expect(shown[0]).toEqual(shown[1])
    expect(partnerRating([shown[0], b])).toEqual(partnerRating([shown[1], b]))
  })
})
