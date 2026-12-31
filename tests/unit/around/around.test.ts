import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { aboutPesewas, ADULT_VERSION, ADULT_WORDS, aroundName, canBeTable, COUNT_FLOOR, dayPart, daysSeen, firstOf, meets, otherPeople, shownCount, stillTime, upFor, UPS, type TableStop } from '../../../layers/around/shared/utils/around'
import { AROUND_HOST_RULES, AROUND_RULES } from '../../../layers/around/shared/utils/aroundRules'
import { siteEnv } from '../../../layers/payments/server/utils/liveKeys'

/** People around (#935, D384, D387) */
const stop = (more: Partial<TableStop> = {}): TableStop => ({ kind: 'experience', priceBasis: 'per_person', minGuests: 1, supplierId: 'partner', hostId: 'host', staysThere: false, published: true, startTime: '07:30', pricePesewas: 23500, ...more })

describe('a number shows only when it points at nobody', () => {
  it('from three people up, whatever the setting says lower', () => {
    expect([0, 1, 2, 3, 4].map(n => shownCount(n, 3))).toEqual([null, null, null, 3, 4])
    expect(shownCount(2, 1)).toBeNull()
    expect(shownCount(4, 5)).toBeNull()
    expect(COUNT_FLOOR).toBe(3)
    expect(AROUND_RULES.fields.find(f => f.key === 'countFrom')).toMatchObject({ min: 3 })
  })
  it('counts people, not trips, and never the one asking, whichever trip they ask from', () => {
    expect(otherPeople(['me', 'me', 'ama', 'ama', 'kofi'], 'me')).toBe(2)
    expect(shownCount(otherPeople(['me', 'me', 'ama'], 'me'), 3)).toBeNull()
  })
})

describe('what can be a table', () => {
  it('a partner\'s thing at a set time that one person can book', () => expect(canBeTable(stop())).toBe(true))
  it.each<[string, Partial<TableStop>]>([
    ['the host\'s own: it would say where they are staying', { supplierId: 'host' }],
    ['a partner\'s, when they sleep there too', { staysThere: true }],
    ['a boat hired whole', { priceBasis: 'group' }],
    ['a thing sold to two or more', { minGuests: 2 }],
    ['a night', { kind: 'stay_night', priceBasis: 'night' }],
    ['a ride', { kind: 'transfer' }],
    ['no set time', { startTime: '' }],
    ['no longer sold', { published: false }],
    ['no price', { pricePesewas: null }]
  ])('not %s', (_n, more) => expect(canBeTable(stop(more))).toBe(false))
  it('only while there is time to book it, with the partner\'s notice', () => {
    const s = { onDate: '2027-03-13', startTime: '07:30', noticeHours: 24 }
    expect(stillTime(s, Date.parse('2027-03-11T23:59:00Z'))).toBe(true)
    expect(stillTime(s, Date.parse('2027-03-12T00:01:00Z'))).toBe(false)
    // Every morning's thing goes at the same moment, so when it goes says nothing about when it is (D388)
    for (const now of ['2027-03-11T23:59:00Z', '2027-03-12T00:01:00Z', '2027-03-12T09:00:00Z']) expect(new Set(['06:00', '07:30', '11:45'].map(startTime => stillTime({ ...s, startTime }, Date.parse(now)))).size).toBe(1)
  })
  it('guesses what it is for, and only ever something on the list', () => {
    expect(upFor({ kind: 'meal', label: 'Riverside dinner' })).toBe('dinner-out')
    expect(upFor({ kind: 'experience', label: 'Guided gorge walk' })).toBe('early-hike')
    expect(upFor({ kind: 'experience', label: 'Boat trip' })).toBe('lake-day')
    expect(upFor({ kind: 'experience', label: 'Highlife band night' })).toBe('live-music')
    expect(new Set(UPS.map(u => u.key)).size).toBe(UPS.length)
  })
})

describe('what a table says before the yes (D388)', () => {
  it('the part of the day, never the time', () => expect(['07:30', '11:59', '12:00', '16:59', '17:00', '21:00'].map(dayPart)).toEqual(['morning', 'morning', 'afternoon', 'afternoon', 'evening', 'evening']))
  it('about what it costs, never the price', () => {
    expect([23_500, 58_700, 41_100, 24_000, 300].map(aboutPesewas)).toEqual([24_000, 58_000, 42_000, 24_000, 2000])
  })
  it('and the rest only to whoever opened it or was told yes', () => {
    const src = readFileSync('layers/around/server/utils/aroundData.ts', 'utf8')
    const card = src.slice(src.indexOf('const card ='), src.indexOf('/** What a guest sees'))
    // Everything exact is behind `tell`, in one place
    expect(card.replace(/told: tell \?[^\n]+/, '')).not.toMatch(/l\.what|l\.partner|time: |pricePesewas: |(?<!dayPart\()l\.startTime|meetingPoint/i)
    expect(src).toContain("t.personId === person.id || toldTo.has(t.id)")
    // The order would tell the time too
    expect(src).toMatch(/u\.tables\.sort\(\(a, b\) => a\.date\.localeCompare\(b\.date\) \|\| PARTS\.indexOf\(a\.part\) - PARTS\.indexOf\(b\.part\) \|\| a\.id/)
  })
})

describe('the days', () => {
  it('from the days they chose before the trip, until it ends', () => {
    expect(daysSeen({ onDate: '2027-03-12', nights: 2 }, 3)).toEqual({ from: '2027-03-09', first: '2027-03-12', until: '2027-03-14' })
    expect(daysSeen({ onDate: '2027-03-12', nights: null }, 0)).toEqual({ from: '2027-03-12', first: '2027-03-12', until: '2027-03-12' })
  })
  it('two trips meet when a day is in both', () => {
    const a = { first: '2027-03-12', until: '2027-03-14' }
    expect(meets(a, { first: '2027-03-14', until: '2027-03-16' })).toBe(true)
    expect(meets(a, { first: '2027-03-15', until: '2027-03-16' })).toBe(false)
  })
})

describe('a first name is a name', () => {
  it('letters, and nothing to reach someone by', () => {
    for (const ok of ['Esi', 'Nana Ama', 'N\'Dri', 'Aïssatou', 'Kɔfi']) expect(aroundName(ok)).toBe(ok)
    for (const no of ['Esi 024 555 0199', 'esi@mail', 'esi.com', '@esi', 'Kojo on Insta', '', ' ', 'x'.repeat(31), null]) expect(aroundName(no)).toBeNull()
  })
  it('starts from the first word on the booking', () => {
    expect(firstOf('Esi Mensah')).toBe('Esi')
    expect(firstOf('0245550199')).toBe('')
  })
})

describe('what is never open by accident', () => {
  it('is off until 82Brands switches it on, and a host can take their stays out', () => {
    expect(AROUND_RULES.defaults.open).toBe('off')
    expect(AROUND_HOST_RULES).toMatchObject({ hostOwned: true, defaults: { offered: 'on' } })
  })
  it('stays off on the live site until the switch is on and the lawyer has said yes (D409)', () => {
    const src = readFileSync('layers/around/server/utils/aroundPeople.ts', 'utf8')
    expect(src).toMatch(/rules\.open === 'on' && \(rules\.lawyer === 'yes' \|\| !live\)/)
    // …and where the site's own name for itself is missing
    expect(src).toMatch(/siteEnv\(env\) === 'production' \|\| env\.RAILWAY_GIT_BRANCH === 'master'/)
    expect(siteEnv({ RAILWAY_ENVIRONMENT_ID: 'x', NUXT_SITE_ENV: 'production', RAILWAY_GIT_BRANCH: 'master' })).toBe('production')
  })
  it('new words in the dialog need a new version', () => expect([ADULT_VERSION, ADULT_WORDS]).toEqual(['2026-12-26', 'I\'m 18 or over, and this is my booking.']))
  it('what one guest is given of another is built field by field', () => {
    const [people, src] = ['aroundPeople', 'aroundData'].map(f => readFileSync(`layers/around/server/utils/${f}.ts`, 'utf8')) as [string, string]
    const [seen, card] = [people.slice(people.indexOf('const seenAs'), people.indexOf('/** Someone with it on')), src.slice(src.indexOf('const card ='), src.indexOf('/** What a guest sees'))]
    for (const part of [seen, card]) {
      expect(part.length).toBeGreaterThan(80)
      expect(part).not.toMatch(/\.\.\.|contactName|\bcode\b|slug|meetingPoint|\blat\b|bookingId/)
    }
  })
})
