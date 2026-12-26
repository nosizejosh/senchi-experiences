import { describe, expect, it } from 'vitest'
import { randomInt } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { cleanTeamName, huntCountdown, daylight, drawnAt, flagWords, HUNT_CHECKS, huntBlockers, huntState, newWords, nextFindAt, plainWord, resultWords, standings, standingWords, type HuntPlan } from '../../../layers/trails/shared/utils/hunt'
import { HUNT_RULES } from '../../../layers/trails/shared/utils/huntRules'
import type { TrailDoc, Treasure } from '../../../layers/trails/shared/utils/trail'

const rules = HUNT_RULES.defaults
const treasure = (id: string, more: Partial<Treasure> = {}): Treasure => ({ id, kind: 'story', name: `The ${id}`, hint: 'Look up', story: 'A story long enough to be one.', lat: 6.21, lng: 0.08, byWater: false, opens: null, closes: null, photo: null, audio: null, ...more })
const trail: TrailDoc = { mode: 'walk', title: 'The grounds', intro: 'A short walk round the grounds.', treasures: [treasure('aaaaaa'), treasure('bbbbbb'), treasure('cccccc')] }
const plan = (more: Partial<HuntPlan> = {}): HuntPlan => ({ trail, uses: ['aaaaaa', 'bbbbbb', 'cccccc'], date: '2027-03-13', from: '10:00', to: '12:00', teams: 2, people: 6, marshals: ['Kofi'], crossing: { none: true }, checks: HUNT_CHECKS.map(c => c.key), now: new Date('2027-03-01T00:00:00Z'), ...more })
const at = (hhmm: string) => ({ at: `2027-03-13T${hhmm}:00Z` })

describe('opening a hunt', () => {
  it('a hunt in daylight, with a marshal and nothing by water, can open', () => expect(huntBlockers(plan(), rules)).toEqual([]))
  it.each<[string, Partial<HuntPlan>, string]>([
    ['a boat trip', { trail: { ...trail, mode: 'boat' } }, 'A hunt is on foot: this trail is a boat trip'],
    ['too few treasures', { uses: ['aaaaaa', 'bbbbbb'] }, 'Use at least 3 treasures'],
    ['a treasure by water', { trail: { ...trail, treasures: [...trail.treasures.slice(0, 2), treasure('cccccc', { byWater: true })] } }, 'The cccccc is by the water: leave it out'],
    ['no time', { from: '' }, 'Give the day, the start and the end'],
    ['ending first', { to: '09:00' }, 'It must end after it starts'],
    ['too long', { to: '13:30' }, 'Keep it to 3 hours'],
    ['in the past', { now: new Date('2027-03-13T10:00:00Z') }, 'The start has passed'],
    ['into dusk', { from: '16:00', to: '17:30' }, 'End by 17:12: the sun sets about 18:12'],
    ['before sunrise', { from: '05:30', to: '07:00' }, 'Start after 06:08, when the sun is up'],
    ['a spot that closes', { trail: { ...trail, treasures: [...trail.treasures.slice(0, 2), treasure('cccccc', { opens: '09:00', closes: '11:00' })] } }, 'The cccccc is open only 09:00 to 11:00: leave it out or move the hunt'],
    ['one team', { teams: 1 }, 'Have 2 to 6 teams'],
    ['teams too big', { people: 12, marshals: ['Kofi', 'Abena'] }, '12 people need at least 3 teams of 4'],
    ['too few marshals', { people: 7 }, '7 people need 2 marshals'],
    ['nothing said about roads', { crossing: null }, 'Say whether anyone crosses a road or a drive, and which marshal stands there'],
    ['a crossing with nobody named', { crossing: { marshal: ' ' } }, 'Say whether anyone crosses a road or a drive, and which marshal stands there'],
    ['someone at the crossing whose number nobody has', { crossing: { marshal: 'Esi' } }, 'Say whether anyone crosses a road or a drive, and which marshal stands there'],
    ['the only marshal is the one at the crossing', { crossing: { marshal: 'Kofi' } }, '6 people need 2 marshals, counting the one at the crossing'],
    ['a check not said yes to', { checks: ['walked', 'cards'] }, 'Confirm: every well, drop and building site on it is covered, locked or closed off']
  ])('says what stops it: %s', (_n, more, words) => expect(huntBlockers(plan(more), rules)).toContain(words))
  it('a crossing with its own marshal can open', () => expect(huntBlockers(plan({ marshals: ['Kofi', 'Abena'], crossing: { marshal: 'Abena' } }), rules)).toEqual([]))
  it('a treasure left out is not checked', () => {
    const wet = { ...trail, treasures: [...trail.treasures, treasure('dddddd', { byWater: true })] }
    expect(huntBlockers(plan({ trail: wet }), rules)).toEqual([])
  })
  it('knows when the sun is up, within three minutes of the published times for Accra', () => {
    // sunrisesunset.io, 4 June 2026: 05:47 and 18:13; alpenglowapp.com, 15 November 2026: 05:49 and 17:41
    const accra = { lat: 5.6037, lng: -0.187 }
    for (const [day, up, down] of [['2026-06-04', 5 * 60 + 47, 18 * 60 + 13], ['2026-11-15', 5 * 60 + 49, 17 * 60 + 41]] as const) {
      const sun = daylight(day, accra)
      expect(Math.abs(sun.sunrise - up), day).toBeLessThanOrEqual(3)
      expect(Math.abs(sun.sunset - down), day).toBeLessThanOrEqual(3)
    }
  })
})

describe('the words on the cards', () => {
  it('no two alike in a hunt, each easy to read and to type', () => {
    for (let i = 0; i < 200; i++) {
      const w = newWords(12, n => randomInt(n))
      expect(new Set(w.map(x => x.split(' ')[0])).size).toBe(12)
      for (const x of w) expect(x).toMatch(/^[A-Z]{3,8} [2-9]{2}$/)
    }
  })
  it('however it is typed', () => {
    for (const t of ['KENTE 47', 'kente47', ' Kente-47. ']) expect(plainWord(t)).toBe('KENTE47')
    expect(plainWord(null)).toBe('')
  })
})

describe('playing', () => {
  const h = { startsAt: '2027-03-13T10:00:00Z', endsAt: '2027-03-13T12:00:00Z', stopped: false }
  const t = (s: string) => Date.parse(`2027-03-13T${s}Z`)
  it('starts and ends by the server\'s clock, to the second', () => {
    expect([t('09:59:59'), t('10:00:00'), t('11:59:59'), t('12:00:00')].map(n => huntState(h, n))).toEqual(['soon', 'on', 'on', 'over'])
    expect(huntState({ ...h, stopped: true }, t('11:00:00'))).toBe('off')
  })
  it('a team\'s next find waits, from its last one', () => {
    expect(nextFindAt([], 10, t('10:30:00'))).toBeNull()
    expect(nextFindAt([at('10:20'), at('10:31')], 10, t('10:40:59'))?.toISOString()).toBe('2027-03-13T10:41:00.000Z')
    expect(nextFindAt([at('10:31')], 10, t('10:41:00'))).toBeNull()
  })
  it('most finds wins; level teams by who got there first; none found share last', () => {
    const teams = [{ idx: 0, finds: [at('10:10'), at('10:50')] }, { idx: 1, finds: [at('10:20'), at('10:40')] }, { idx: 2, finds: [] }, { idx: 3, finds: [at('10:05'), at('10:30'), at('11:59')] }, { idx: 4, finds: [] }]
    expect(standings(teams).map(x => [x.idx, x.place])).toEqual([[3, 1], [1, 2], [0, 3], [2, 4], [4, 4]])
  })
  it('a team\'s name is a name, not a link or a number to call', () => {
    expect(cleanTeamName('  The  Lost Goats ')).toBe('The Lost Goats')
    expect(cleanTeamName('Ɛkua’s Crew')).toBe('Ɛkua’s Crew')
    for (const bad of ['', 'x', 'a'.repeat(25), 'see goats.com', '<b>hi</b>', 'call 024 123 4567', '0241234567', null]) expect(cleanTeamName(bad), String(bad)).toBeNull()
  })
})

describe('what the page says', () => {
  const team = (id: string, ...times: string[]) => ({ id, idx: Number(id), name: `Team ${id}`, finds: times.map(at) })
  const says = (mine: string | null, ...teams: ReturnType<typeof team>[]) => standingWords(standings(teams), mine)
  it('how my team stands', () => {
    expect(says('1', team('1'), team('2'))).toBe('Nobody has found one yet')
    expect(says('1', team('1', '10:10', '10:30'), team('2'))).toBe('You\'re ahead by two')
    expect(says('1', team('1', '10:10'), team('2', '10:20'))).toBe('You\'re ahead: you got there first')
    expect(says('2', team('1', '10:10'), team('2', '10:20'))).toBe('Level with Team 1, who got there first')
    expect(says('2', team('1', '10:10', '10:30'), team('2', '10:20'))).toBe('One behind Team 1')
    expect(says(null, team('1', '10:10'), team('2'))).toBe('Team 1 are ahead')
  })
  it('who won', () => {
    const won = (mine: string | null, ...teams: ReturnType<typeof team>[]) => resultWords(standings(teams), mine)
    expect(won('1', team('1'), team('2'))).toBe('Nobody found one this time')
    expect(won('1', team('1', '10:10'), team('2'))).toBe('You win it')
    expect(won('2', team('1', '10:10'), team('2'))).toBe('Team 1 win it')
    expect(won('2', team('1', '10:10'), team('2', '10:10'))).toBe('Team 1 and Team 2 share it')
  })
  it('the flags and the clock', () => {
    expect([8, 3, 1, 0].map(n => flagWords(n, 8))).toEqual(['No flags yet', 'Three treasures have no flag yet', 'One treasure has no flag yet', 'Every treasure has a flag'])
    expect([0, 59_001, 760_000, 3_900_000, 86_400_000, 172_800_000].map(huntCountdown)).toEqual(['00:00', '01:00', '12:40', '1 h 05', '24 h 00', '2 days'])
  })
})

describe('the drawing', () => {
  // A yard about 45 metres across, two treasures 3 metres apart
  const yard = [{ id: 'a', lat: 6.21, lng: 0.08 }, { id: 'b', lat: 6.2104, lng: 0.0801 }, { id: 'c', lat: 6.21003, lng: 0.08 }, { id: 'd', lat: 6.2102, lng: 0.0803 }]
  it('keeps north up and east right, inside its edges, every spot apart from the next', () => {
    const { spots, across } = drawnAt(yard)
    const p = Object.fromEntries(spots.map(s => [s.id, s]))
    expect(p.b!.y).toBeLessThan(p.a!.y)
    expect(p.d!.x).toBeGreaterThan(p.a!.x)
    for (const s of spots) for (const v of [s.x, s.y]) expect(v >= 12 && v <= 88).toBe(true)
    for (const a of spots) for (const b of spots) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(12)
    expect(across).toBe(40)
  })
  it('twelve in one spot still come apart', () => {
    const { spots } = drawnAt(Array.from({ length: 12 }, (_, i) => ({ id: String(i), lat: 6.21, lng: 0.08 })))
    for (const a of spots) for (const b of spots) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(8)
  })
  it('gives nothing a coordinate could be read from', () => {
    expect(JSON.stringify(drawnAt(yard))).not.toMatch(/6\.21|0\.08|lat|lng/)
  })
})

describe('what a hunt never gives away', () => {
  it('the view players get is built field by field: no word, no coordinate, no other number but the marshal\'s', () => {
    const src = readFileSync('layers/trails/server/utils/huntData.ts', 'utf8')
    const view = src.slice(src.indexOf('export async function huntView'), src.indexOf('/* ----- What a member does'))
    expect(view.length).toBeGreaterThan(500)
    expect(view).not.toMatch(/\bword\b|\blat\b|\blng\b/)
    // Nothing is spread into it, whatever it's called, but the four fields `person()` builds
    expect(view.replaceAll('...person(m)', '')).not.toMatch(/\.\.\./)
  })
})
