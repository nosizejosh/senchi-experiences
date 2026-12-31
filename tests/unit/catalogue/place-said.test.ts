/** Places in the guest's own words (#1270, D470) */
import { describe, expect, it } from 'vitest'
import { matched, placeSaid, placesFor, sayFeel, sayWhen } from '../../../layers/catalogue/app/lib/placeSaid'
import { parseStayWords } from '../../../layers/catalogue/shared/utils/stayWords'
import { parseStayWish } from '../../../layers/catalogue/shared/utils/planChange'
import { asProven, TOWNS } from '../../../layers/catalogue/app/lib/ghanaTowns'

const read = (s: string, bare = false) => { const p = placeSaid(s, { bare }); return [p.to?.name ?? null, p.from?.name ?? null, p.rest] }

describe('where to, and where from', () => {
  it('after near, in, at or to; from says where they start', () => {
    expect(read('A quiet weekend near Akosombo')).toEqual(['Akosombo', null, 'A quiet weekend'])
    expect(read('from Kumasi to Senchi, two of us')).toEqual(['Senchi', 'Kumasi', 'two of us'])
    expect(read('a birthday in cape coast next weekend')).toEqual(['Cape Coast', null, 'a birthday next weekend'])
    expect(read('coming from Tema New Town')).toEqual([null, 'Tema New Town', ''])
    expect(read('a day out from Kotoka airport')).toEqual([null, 'Kotoka airport', 'a day out'])
  })
  it('a town by itself first, or anywhere where the box asks where', () => {
    for (const bare of [true, false]) expect(read('Akosombo, from Friday', bare)).toEqual(['Akosombo', null, 'from Friday'])
    expect(read('Akosombo weekend for two')).toEqual(['Akosombo', null, 'weekend for two'])
    expect(read('two of us, Akosombo please', true)[0]).toBe('Akosombo')
    // Someone's colleagues aren't where they are going
    expect(read('a party for my Kumasi colleagues').slice(0, 2)).toEqual([null, null])
  })
  it('the ways people say where they start and want to go', () => {
    expect(read('we live in Tema and want Senchi')).toEqual(['Senchi', 'Tema', ''])
    expect(read('visit Akosombo next weekend')).toEqual(['Akosombo', null, 'next weekend'])
    expect(read('Accra to Akosombo for two')).toEqual(['Akosombo', 'Accra', 'for two'])
    expect(read('from Accra to Ho')).toEqual(['Ho', 'Accra', ''])
    expect(read('We\'re in Kumasi, a day out near Senchi')).toEqual(['Senchi', 'Kumasi', 'a day out'])
  })
  it('no town is left in the words an address carries, said however', () => {
    for (const s of ['Weekend at Akosombo or Ho', 'near Akosombo or Senchi', 'a party for my Kumasi colleagues', 'Ho or Wa, you pick', 'Cape Coast and Elmina in March', 'Tema New Town to Senchi, then Ada']) {
      const { rest } = placeSaid(s)
      expect(TOWNS.filter(t => new RegExp(`(?<!\\p{L})${t.name}(?!\\p{L})`, t.name.length > 3 ? 'iu' : 'u').test(rest)).map(t => t.name), `${s} → ${rest}`).toEqual([])
    }
  })
  it('never makes a place of another word', () => {
    for (const s of ['dinner by the lake', 'in May', 'from Friday', 'going home to mum', 'in total', 'what for', 'near me', 'a boat to nowhere']) expect(read(s, true).slice(0, 2), s).toEqual([null, null])
    // Ho, Wa and the like need "in" or "to"
    expect(read('ho ho ho', true)[0]).toBeNull()
    expect(read('a weekend in Ho')[0]).toBe('Ho')
  })
  it('every town is read after "near", whole', () => {
    for (const t of TOWNS) expect(placeSaid(`two nights near ${t.name} for four`).to?.name, t.name).toBe(t.name)
  })
})

it('suggestions keep the words before', () => {
  expect(placesFor('A quiet weekend near ako', 'ako').map(p => p.words)).toEqual(['A quiet weekend near Akosombo'])
  expect(placesFor('near zzz', 'zzz')).toEqual([])
})
it('marks the letters typed', () => {
  expect(matched('Akosombo', 'akos')).toEqual(['', 'Akos', 'ombo'])
  expect(matched('Tema New Town', 'new')).toEqual(['Tema ', 'New', ' Town'])
  expect(matched('Akosombo', 'x(')).toEqual(['Akosombo', '', ''])
})

describe('changing what was said, in the guest\'s own words', () => {
  const o = { today: '2027-01-06', earliest: '2027-01-07', latest: '2027-12-01', weekend: [5, 6], midweek: [2, 3] }
  const day = (s: string) => parseStayWords(placeSaid(s).rest, o)?.date
  it('another day, read back as that day', () => {
    expect(sayWhen('A quiet weekend near Akosombo', 'next weekend')).toBe('A quiet weekend near Akosombo, next weekend')
    expect(sayWhen('A quiet weekend near Akosombo', 'midweek')).toBe('A quiet few days near Akosombo, midweek')
    expect(sayWhen('Two of us next weekend', 'this weekend')).toBe('Two of us, this weekend')
    expect(sayWhen('from Friday', 'midweek')).toBe('midweek')
    for (const said of ['A quiet weekend near Akosombo', 'a birthday on 14 March', 'two nights from Friday near Ho', 'a weekend in March for two', 'lunch tomorrow', 'fri to sun', '12 to 14 february', 'something midweek', 'March 26th for six', 'a boat, this weekend']) {
      expect(day(sayWhen(said, 'this weekend')), said).toBe('2027-01-08')
      expect(day(sayWhen(said, 'next weekend')), said).toBe('2027-01-15')
      expect(day(sayWhen(said, 'midweek')), said).toBe('2027-01-12')
      // Changed twice, and back
      expect(day(sayWhen(sayWhen(said, 'midweek'), 'next weekend')), said).toBe('2027-01-15')
    }
  })
  it('another feel, or none', () => {
    expect(sayFeel('A quiet weekend near Akosombo', 'lively')).toBe('A lively weekend near Akosombo')
    expect(sayFeel('A quiet weekend near Akosombo', null)).toBe('A weekend near Akosombo')
    expect(sayFeel('A boat day', 'quiet')).toBe('A boat day, quiet')
    expect(parseStayWish(sayFeel('peaceful, by the water', 'lively')).feel).toBe('lively')
  })
})

describe('the places our scouts proved, in a sentence (#1321, D483)', () => {
  const at = (name: string, use = 'see', lat = 6.2) => ({ name, region: 'Eastern', lat, lng: 0.05, use })
  const proven = asProven([
    at('Zebra Falls'), at('Royal Zebra Hotel', 'stay'), at('Satawa', 'town'), at('Kempinski', 'stay'), at('Afrikiko\'s Garden', 'stay'), at('The Zebra Bridge', 'landmark'),
    // Not clear in a sentence: two of one name, a town's own name, and names that only say what it is
    at('Goil Zebra', 'road'), at('Goil Zebra', 'road', 9), at('Senchi', 'stay', 9), at('Market', 'market', 9), at('Central Market', 'market', 9), at('Police Station', 'help', 9), at('Friday', 'stay', 9), at('The Weekend', 'stay', 9),
    at('Health Centre', 'help', 9), at('Post Office', 'landmark', 9), at('Lakeside', 'stay', 9), at('Swimming Pool', 'see', 9),
    at('Tema Station', 'landmark'), at('Tema Station', 'landmark', 9), at('Tema Station Lodge', 'stay'),
    at('Community 2', 'town'), at('Café Kwae', 'stay'), at('Aylo\'s Bay', 'stay'), at('St. Mary\'s Grotto'), at('Shai-Hills Reserve'), at('Asaaseɛ Lodge', 'stay'), at('Wli', 'town')
  ])
  const say = (s: string, bare = false) => { const p = placeSaid(s, { bare, proven }); return [p.to?.name ?? null, p.from?.name ?? null, p.rest] }
  it('is where they are going, or start, as a town is, and a landmark or hotel is a spot', () => {
    expect(say('A quiet weekend near Zebra Falls')).toEqual(['Zebra Falls', null, 'A quiet weekend'])
    expect(say('from the royal zebra hotel to Satawa, two of us')).toEqual(['Satawa', 'Royal Zebra Hotel', 'two of us'])
    expect(say('Zebra Falls weekend for two')).toEqual(['Zebra Falls', null, 'weekend for two'])
    expect(say('Satawa, from Friday', true)).toEqual(['Satawa', null, 'from Friday'])
    for (const s of ['Kempinski weekend for two', 'visit Kempinski next weekend']) expect(say(s)[0], s).toBe('Kempinski')
    expect(say('Kempinski, from Friday', true)).toEqual(['Kempinski', null, 'from Friday'])
    expect(say('a weekend in Wli')).toEqual(['Wli', null, 'a weekend'])
    expect(say('a birthday at Kempinski')).toEqual(['Kempinski', null, 'a birthday'])
    expect(say('lunch at Afrikiko’s garden')).toEqual(['Afrikiko\'s Garden', null, 'lunch'])
    for (const s of ['near Zebra Bridge', 'near the zebra bridge']) expect(say(s)[0]).toBe('The Zebra Bridge')
    expect(placeSaid('near Zebra Falls', { proven }).to).toMatchObject({ lat: 6.2, spot: true })
    expect(placeSaid('near Satawa', { proven }).to).not.toHaveProperty('spot')
  })
  it('without the list, or before it comes, only the towns are', () => {
    expect(read('near Zebra Falls')).toEqual([null, null, 'near Zebra Falls'])
    expect(read('near Akosombo')).toEqual(say('near Akosombo'))
  })
  it('never guesses: an ordinary word, a day, two of one name or a town\'s own name', () => {
    for (const s of ['near the market', 'a central market day', 'near the police station', 'two nights from Friday', 'the weekend for two', 'for the weekend', 'near Goil Zebra', 'near the health centre', 'near the post office', 'a quiet weekend by the lakeside', 'near Tema Station', 'Tema Station, from Friday']) expect(say(s, true).slice(0, 2), s).toEqual([null, null])
    expect(placeSaid('near Senchi', { proven }).to).toMatchObject({ name: 'Senchi', lat: 6.221 })
    // Every day and who still reads as it did
    expect(say('two nights from Friday near the market')[2]).toBe('two nights from Friday near the market')
  })
  it('however it is typed: accents, dots, apostrophes, hyphens, and no longer number', () => {
    for (const [s, name] of [['near cafe kwae', 'Café Kwae'], ['near Aylos Bay', 'Aylo\'s Bay'], ['near St Marys Grotto', 'St. Mary\'s Grotto'], ['near shai hills reserve', 'Shai-Hills Reserve'], ['near Asaasee Lodge', 'Asaaseɛ Lodge'], ['near Community 2, two of us', 'Community 2'], ['near Tema Station Lodge', 'Tema Station Lodge']] as const) expect(say(s)[0], s).toBe(name)
    expect(say('near Community 25 for two')).toEqual([null, null, 'near Community 25 for two'])
    expect(say('a quiet place with a swimming pool')[2]).toBe('a quiet place with a swimming pool')
  })
  it('two of one name are known to be a place, so a pick can stand where the words did', () => {
    const p = placeSaid('A weekend near Tema Station for two', { proven })
    expect([p.to, p.toWas, p.rest]).toEqual([null, 'near Tema Station', 'A weekend for two'])
    expect(say('from Tema Station to Akosombo')).toEqual(['Akosombo', null, ''])
  })
  it('works without what older phones lack', () => {
    const [group, of] = [Map.groupBy, [...proven]]
    // @ts-expect-error: Safari before 17.4 has none
    Map.groupBy = undefined
    try { expect(placeSaid('near Zebra Falls', { proven: of }).to?.name).toBe('Zebra Falls') }
    finally { Map.groupBy = group }
  })
  it('none is left in the words an address carries, understood or not', () => {
    for (const s of ['Zebra Falls or Satawa', 'near Goil Zebra', 'a party for our Royal Zebra Hotel staff', 'dinner in Kempinski or Akosombo', 'we love The Zebra Bridge']) expect(say(s)[2], s).not.toMatch(/zebra|satawa|kempinski|akosombo/i)
  })
  it('suggests those the words alone would find again', () => {
    expect(placesFor('A weekend near zeb', 'zeb', proven).map(p => [p.words, p.kind])).toEqual([['A weekend near Zebra Falls', 'landmark'], ['A weekend near Royal Zebra Hotel', 'hotel'], ['A weekend near The Zebra Bridge', 'landmark']])
    for (const p of placesFor('near zebra', 'zebra', proven, 9)) expect(say(p.words)[0]).toBe(p.name)
    expect(placesFor('near the zebra b', 'zebra b', proven).map(p => p.words)).toEqual(['near the Zebra Bridge'])
    expect(placesFor('near goil', 'goil', proven)).toEqual([])
  })
  it('five thousand of them are no wait', () => {
    const many = asProven(Array.from({ length: 5000 }, (_, i) => at(`Lodge ${String.fromCharCode(97 + i % 26, 97 + (i / 26 | 0) % 26, 97 + (i / 676 | 0))}xyz`, 'stay')))
    placeSaid('near Akosombo', { proven: many })
    const from = performance.now()
    for (let i = 0; i < 20; i++) placeSaid('A quiet weekend near Lodge caaxyz for four', { proven: many })
    expect((performance.now() - from) / 20).toBeLessThan(50)
  })
})
