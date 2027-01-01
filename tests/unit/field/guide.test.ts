import { describe, expect, it } from 'vitest'
import { guideFound, GUIDE_KINDS, guideConsentSentence, guideStepLine, guideSteps, guideStepsDone, readGuideAsk, type GuideArea, type GuideCard } from '../../../layers/field/shared/utils/guide'
import { checkGuideWords, freeSlug, guideBlock, guideKindName, guideSlug, guideWhen, namesSomebody, townNear, townOfArea, type GuideWords } from '../../../layers/field/shared/utils/guideFacts'
import { GUIDE_ASKS, hearGuide, topicsOf } from '../../../layers/field/shared/utils/guideHear'
import { FIRST_CATEGORIES } from '../../../layers/field/shared/utils/scouts'

/** The guide's rules (#1128, D514 to D516) */
const ok = { kind: 'water', prospectIds: [] as string[], off: false, consented: true, turnedDown: false, stage: 'located' as const, areaId: 'a' }
describe('which places have a page (D514, D515)', () => {
  it('one with a yes on file, in an open area, from located on', () => {
    for (const stage of ['located', 'verified', 'tried', 'bookable'] as const) expect(guideBlock({ ...ok, stage }), stage).toBeNull()
  })
  it('never one that isn\'t for sale, has no yes, was turned down, is only heard of, or is in no area', () => {
    expect(guideBlock({ ...ok, off: true })).toMatch(/isn't for sale/)
    expect(guideBlock({ ...ok, off: true, stage: 'bookable' })).toMatch(/isn't for sale/)
    expect(guideBlock({ ...ok, consented: false, stage: 'bookable' })).toMatch(/no yes on file/)
    expect(guideBlock({ ...ok, turnedDown: true })).toMatch(/isn't for us/)
    expect(guideBlock({ ...ok, turnedDown: true, stage: 'bookable' })).toMatch(/isn't for us/)
    expect(guideBlock({ ...ok, stage: 'heard' })).toMatch(/only heard of/)
    expect(guideBlock({ ...ok, areaId: null })).toMatch(/no open area/)
  })
})

it('a place to stay is on it only once a scout has been there, or guests can book it (D486)', () => {
  expect(guideBlock({ ...ok, kind: 'stay', stage: 'tried' })).toMatch(/no scout has been there/)
  expect(guideBlock({ ...ok, kind: 'stay', prospectIds: ['p'] })).toBeNull()
  expect(guideBlock({ ...ok, kind: 'stay', stage: 'bookable' })).toBeNull()
})

describe('where, without saying where (D515)', () => {
  const towns = [{ name: 'Akosombo', lat: 6.296, lng: 0.051, rank: 1 }, { name: 'Senchi', lat: 6.221, lng: 0.087, rank: 2 }, { name: 'Atimpoku', lat: 6.231, lng: 0.091, rank: 3 }]
  it('the nearest town, and none further than 8 km', () => {
    expect(townNear({ lat: 6.2237, lng: 0.0889 }, towns)?.name).toBe('Senchi')
    expect(townNear({ lat: 6.5, lng: 0.4 }, towns)).toBeNull()
  })
  it('an area goes by its biggest town', () => {
    expect(townOfArea({ lat: 6.24, lng: 0.08, radiusMetres: 8000 }, towns)?.name).toBe('Akosombo')
    expect(townOfArea({ lat: 9, lng: 0, radiusMetres: 3000 }, towns)).toBeNull()
  })
})

describe('words for guests', () => {
  const w = (more: Partial<GuideWords> = {}): GuideWords => ({ title: 'Night fishing', lead: 'Go out on the Volta after dark.', story: 'The boats go out once it is fully dark, and the fish come to the light.', howLong: 'About three hours', photoId: null, photoAlt: null, ...more })
  it('are tidied and kept', () => {
    expect(checkGuideWords(w({ title: '  Night   fishing ', story: `${w().story}\r\n\r\n  Then you eat. ` }))).toEqual({ words: w({ story: `${w().story}\nThen you eat.` }) })
  })
  it.each([
    ['a price', { lead: 'Only GH₵ 200 for a night on the Volta.' }], ['a price in words', { story: `${w().story} It is 200 cedis.` }], ['a price in dollars', { story: `${w().story} About $20.` }],
    ['a phone', { lead: 'Ring 024 555 0199 for a night on the Volta.' }], ['an email', { story: `${w().story} Write to boats@example.com.` }], ['a link', { story: `${w().story} See www.boats.com` }], ['a handle', { story: `${w().story} Find @lampboats there.` }],
    ['a pin', { story: `${w().story} They wait at 6.22371, 0.08893.` }], ['a plus code', { story: `${w().story} At 6CQX+3F.` }], ['a price in how long', { howLong: 'GHS 50 an hour' }],
    ...['It is 200 a head.', 'Only 12 bucks.', 'Pay 150 per person.', 'Price: 200', 'Call zero two four five five five oh one nine nine.', 'Twenty dollars.', 'USD 20', 'Two hundred a person.', 'At 6.2134 N, 0.0912 E.', 'At 6°12\'48"N.', 'GhanaPost EY-0123-4567', 'See bit.ly/abc', 'Write to kofi at gmail dot com.', 'Find them on Instagram.', 'Turn left after the bridge.', 'It is behind the Total station.', 'Take the second junction.'].map(x => [x, { story: `${w().story} ${x}` }] as [string, Partial<GuideWords>])
  ])('refuse %s', (_, more) => expect(checkGuideWords(w(more))).toHaveProperty('problem'))
  it('take times, distances and how many', () => {
    for (const story of ['The boat leaves at 5.30 and is back by 9. It takes 12 people and 3 nets, every night.', 'It takes 12 people per boat, and you walk 200 steps. Bring 2 litres of water each; the dam was built in 1965.', 'They cook for 6 a side, one, two, three pots at once. Turn the net over, and after the rain the river is brown.', 'They cook 20 pounds of tilapia, and tell you about money before the cedi.', 'Pay attention: 3 knots. After the church service the band plays behind the school.', 'Turn off your lamp, count one, two, three, four, five and pull.', 'You walk 2.5 km up, 1,200 steps in all, and the wall at the top is 114 metres high.']) expect(checkGuideWords(w({ story })), story).toHaveProperty('words')
  })
  it('a photo needs saying for who can\'t see it', () => {
    expect(checkGuideWords(w({ photoId: 'x' }))).toHaveProperty('problem')
    expect(checkGuideWords(w({ photoAlt: 'A lamp' }))).toEqual({ words: w() })
  })
  it('a name is found as a word, whole or in part, and a title isn\'t a name', () => {
    expect(namesSomebody('Ask for Akosua by the water', ['Akosua Testerman'])).toBe(true)
    expect(namesSomebody('Akosua\'s boats', ['akosua testerman'])).toBe(true)
    expect(namesSomebody('Madam sells fish there', ['Madam Esi'])).toBe(false)
    expect(namesSomebody('The yawning hippo', ['Yaw'])).toBe(false)
    expect(namesSomebody('Yaw takes you out', ['Yaw'])).toBe(true)
    expect(namesSomebody('Ask for Esi there', ['Esi Mensah'])).toBe(true)
    expect(namesSomebody('The man at the boat', ['Ama Man'])).toBe(false)
    expect(namesSomebody('Anything', [null, undefined, ''])).toBe(false)
  })
  it('an address is made once from its title, and never one taken', () => {
    expect(guideSlug('Palm wine at the tapper\'s farm')).toBe('palm-wine-at-the-tappers-farm')
    expect(guideSlug('Café: the Volta’s edge!')).toBe('cafe-the-voltas-edge')
    expect(freeSlug('Night fishing', ['night-fishing', 'night-fishing-2'])).toBe('night-fishing-3')
    expect(freeSlug('In', [])).toBe('in-2')
    expect(freeSlug('₵₵', [])).toBe('place')
  })
})

describe('what a page says', () => {
  it('when it is on', () => {
    expect(guideWhen([1, 2, 3, 11, 12], [5, 6])).toBe('November to March, on Fridays and Saturdays')
    expect(guideWhen([12, 1], [])).toMatch(/^(December and January|January and December)$/)
    expect(guideWhen([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [0, 1, 2, 3, 4, 5, 6])).toBe('All year, every day')
    expect(guideWhen([], [1, 2, 3, 4, 5, 6])).toBe('Every day but Sunday')
    expect(guideWhen([5, 7], [])).toBe('May and July')
    expect(guideWhen([], [])).toBeNull()
  })
  it('how far I\'ve got, never further than it has come', () => {
    expect((['heard', 'located', 'verified', 'tried', 'bookable'] as const).map(guideStepsDone)).toEqual([0, 1, 2, 3, 4])
    expect(guideSteps(4, '2026-12-12')).toBe('All the way. I tried it myself on 12 December 2026.')
    expect(guideSteps(4, null)).toBe('All the way.')
    for (const n of [1, 2]) expect(guideSteps(n, null)).not.toMatch(/tried it myself/)
    expect(guideStepLine(2)).toMatch(/checked/)
  })
  it('each kind the atlas ships with has words, and one somebody added goes by its name', () => {
    expect(FIRST_CATEGORIES.map(c => c.key).filter(k => !(k in GUIDE_KINDS))).toEqual([])
    expect(guideKindName('wellness', 'Wellness')).toBe('Wellness')
  })
  it('the sentence beside the tick names texts, or none may go by text (D339)', () => expect(guideConsentSentence('Night fishing')).toMatch(/once, on WhatsApp, by text or by email, when Night fishing can be booked\. I can stop it at any time\./))
})

describe('what somebody is after (D514)', () => {
  it('is heard by our own lists, a thing before a kind', () => {
    expect(hearGuide('fishing with the boys on Saturday')).toEqual({ what: 'fishing', kind: 'water' })
    expect(hearGuide('somewhere with live music')).toMatchObject({ what: 'live music' })
    expect(hearGuide('a boat on the river')).toEqual({ what: null, kind: 'water' })
    expect(hearGuide('asdf')).toBeNull()
    for (const t of ['I can\'t swim, no boats please', 'not a bar', 'can we make it Saturday for two', 'a party of six']) expect(hearGuide(t), t).toBeNull()
    expect(hearGuide('no boats. Somewhere quiet')).toEqual({ what: null, kind: 'nature' })
  })
  const card = (slug: string, kind: string, bookable = false, topics: string[] = []) => ({ slug, kind, bookable, topics } as GuideCard)
  const area = { places: [card('a', 'water', true, ['fishing']), card('b', 'water'), card('c', 'craft')], kinds: [{ key: 'water', name: 'On the water', places: 2 }, { key: 'craft', name: 'Making something', places: 1 }], asks: GUIDE_ASKS } as unknown as GuideArea
  const say = (kind: string | null, what: string | null = null) => guideFound(area, { kind, what })
  it('is answered in a sentence that is true of what is under it', () => {
    expect(say(null).line).toBe('I know three places here. One you can book today.')
    expect(say('water').line).toBe('I know two places on the water. One you can book today.')
    expect(say('craft').line).toBe('I know one place where you make something. You can\'t book it yet.')
    expect(say('water', 'fishing')).toMatchObject({ line: 'I know one place for fishing. You can book it today.', none: false })
  })
  it('with nothing that fits it says so, and shows only the closest', () => {
    const r = say('water', 'jet ski')
    expect(r.line).toBe('I don\'t know anywhere for jet ski here yet.')
    expect(r.note).toBe('I only show places I know are really there. This is the closest I have for a day on the water.')
    expect(r.places.map(p => p.slug)).toEqual(['a', 'b'])
    expect(say('food')).toMatchObject({ none: true, line: 'I don\'t know anywhere to eat well here yet.' })
  })
  it('an address says back nothing a link made up', () => {
    expect(readGuideAsk({ kind: 'water', what: 'fishing' }, area)).toEqual({ kind: 'water', what: 'fishing' })
    expect(readGuideAsk({ kind: 'constructor', what: 'my ex, a thief' }, area)).toEqual({ kind: null, what: null })
    expect(readGuideAsk({ kind: ['water'], what: 3 }, area)).toEqual({ kind: null, what: null })
  })
  it('a place answers what its own words say', () => expect(topicsOf({ title: 'Night fishing with lamps', lead: 'On the Volta.' })).toEqual(['fishing']))
})
