import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { busSeats, closesOn, movedUntil, openProblem, openState, ORGANISER_GROUPS, organiserLine, organiserMissing, organiserSlug, placesProblem, wheelSide, type OpenFacts } from '../../../layers/organisers/shared/utils/organisers'
import { ORGANISER_RULES } from '../../../layers/organisers/shared/utils/organiserRules'
import { applicationWords, APPROVAL_CHECKS, KIND_WORDS } from '../../../layers/shared/shared/utils/orgApplication'
import { RESERVED_SLUGS } from '../../../server/utils/orgSlug'

/** Tour organisers (#892, D415 to D418): what the pages and the server agree on */
const TODAY = '2027-03-01'
const facts = (f: Partial<OpenFacts> = {}): OpenFacts => ({ live: true, now: true, places: 24, until: '2027-03-05', named: 15, booked: false, firstDay: '2027-03-13', ...f })

describe('whether someone new can join', () => {
  it('open while there is room, up to and on the last day', () => {
    expect(openState(facts(), TODAY)).toBe('open')
    expect(openState(facts(), '2027-03-05')).toBe('open')
    expect(openState(facts({ named: 23 }), TODAY)).toBe('open')
  })
  it('full at its places, closed after the last day or when its organiser closes it', () => {
    expect(openState(facts({ named: 24 }), TODAY)).toBe('full')
    expect(openState(facts(), '2027-03-06')).toBe('closed')
    expect(openState(facts({ now: false }), TODAY)).toBe('closed')
    expect(openState(facts({ until: null }), TODAY)).toBe('closed')
    expect(openState(facts({ places: null }), TODAY)).toBe('closed')
  })
  it('never after the trip has begun, when its date moved before the last day', () => {
    expect(openState(facts({ firstDay: '2027-03-02' }), '2027-03-03')).toBe('closed')
  })
  it('a booking or a pause comes before everything else', () => {
    expect(openState(facts({ booked: true, live: false, named: 24 }), TODAY)).toBe('booked')
    expect(openState(facts({ live: false, named: 24 }), TODAY)).toBe('paused')
  })
})

describe('opening a trip', () => {
  const f = { named: 3, firstDay: '2027-03-13', max: 40 }
  it('takes places from the people already in up to the setting, and a last day from today to the trip', () => {
    expect(openProblem({ places: 3, until: TODAY }, f, TODAY)).toBeNull()
    expect(openProblem({ places: 40, until: '2027-03-13' }, f, TODAY)).toBeNull()
    expect(openProblem({ places: 2, until: TODAY }, f, TODAY)).toMatch(/3 people are in/)
    expect(openProblem({ places: 41, until: TODAY }, f, TODAY)).toBe('A trip takes 40 people at most.')
    expect(openProblem({ places: 10, until: '2027-02-28' }, f, TODAY)).toMatch(/from today/)
    expect(openProblem({ places: 10, until: '2027-03-14' }, f, TODAY)).toMatch(/before the trip/)
    expect(openProblem({ places: 10.5, until: TODAY }, f, TODAY)).not.toBeNull()
  })
  it('a setting turned down keeps the people who are in', () => {
    expect(openProblem({ places: 45, until: TODAY }, { ...f, named: 45 }, TODAY)).toBeNull()
  })
  it('starts from some days before the trip, never a day gone by or after it', () => {
    expect(closesOn('2027-03-13', 7, TODAY)).toBe('2027-03-06')
    expect(closesOn('2027-03-03', 7, TODAY)).toBe(TODAY)
    expect(closesOn(TODAY, 7, TODAY)).toBe(TODAY)
    expect(closesOn('2027-03-13', 0, TODAY)).toBe('2027-03-13')
  })
  it('keeps its distance when the trip\'s day moves', () => {
    expect(movedUntil('2027-03-06', '2027-03-13', '2027-03-20', TODAY)).toBe('2027-03-13')
    expect(movedUntil('2027-03-06', '2027-03-13', '2027-03-04', TODAY)).toBe(TODAY)
  })
  it('says how many places are left when a party is too big', () => {
    expect(placesProblem(2, 2)).toBeNull()
    expect(placesProblem(2, 1)).toBe('Only 1 place is left.')
    expect(placesProblem(3, 2)).toBe('Only 2 places are left.')
    expect(placesProblem(1, 0)).toBe('The last place went just now.')
  })
})

describe('an organiser\'s page', () => {
  it('its line carries no link, address or number', () => {
    expect(organiserLine('  Days out for   old students. ')).toBe('Days out for old students.')
    expect(organiserLine('')).toBeNull()
    for (const bad of ['See www.evil.example', 'https://x.y', 'Book at trips.com now', 'me@example', 'Ring 024 455 5019', '<b>Hi</b>', 'x'.repeat(161)]) expect(organiserLine(bad), bad).toBe(false)
  })
  it('says what is missing in the form\'s order, and nothing when it can be sent', () => {
    const all = { name: 'Nana Yaw', photo: true, line: 'Days out for old students.', takes: ['alumni'], phone: '+233245550142', licence: 'none' as const }
    expect(organiserMissing(all)).toEqual([])
    expect(organiserMissing({ name: '', photo: false, line: null, takes: [], phone: null, licence: null }).map(m => m.field)).toEqual(['name', 'photo', 'line', 'takes', 'phone', 'licence'])
  })
  it('its address comes from the name', () => {
    expect(organiserSlug('Nana Yaw Boateng')).toBe('nana-yaw-boateng')
    expect(organiserSlug(' Kofí & Sons ')).toBe('kofi-sons')
    for (const s of ['o', 'organise', 'organiser-agreement']) expect(RESERVED_SLUGS).toContain(s)
  })
  it('has words of its own in System and in emails', () => {
    expect(KIND_WORDS.organiser.label).toBeTruthy()
    expect(applicationWords('organiser', 'approved').title).toBe('Your page is live')
    for (const c of APPROVAL_CHECKS) expect(c.organiser).toBeTruthy()
    expect(ORGANISER_GROUPS.length).toBeGreaterThan(3)
  })
})

describe('the bus on the join page', () => {
  it('fills from the front, then the places being asked for', () => {
    expect(busSeats(5, 2, 1)).toEqual(['taken', 'taken', 'mine', 'free', 'free'])
  })
  it('has the wheel on the left in Ghana, on the right where they drive on the left (Josh, 27 Dec)', () => {
    expect([wheelSide('GH'), wheelSide(null), wheelSide('NG')]).toEqual(['left', 'left', 'left'])
    expect([wheelSide('KE'), wheelSide('gb')]).toEqual(['right', 'right'])
  })
})

describe('what a stranger is never given (D416)', () => {
  const src = readFileSync('layers/organisers/server/utils/openTrips.ts', 'utf8')
  const stranger = src.slice(src.indexOf('export async function strangerTrip'), src.indexOf('export interface OrganiserTrip'))
  it('their view is built field by field, with where to meet left out', () => {
    expect(stranger).toContain('place: null')
    expect(stranger).not.toMatch(/\.\.\.(s|g|g\.plan)\b/)
    expect(stranger).not.toMatch(/groupMember|rosterOf|groupComment|firstName|phone|s\.place/)
  })
  it('the group page asks for it whenever a trip was ever opened and nobody is signed into the plan', () => {
    const view = readFileSync('layers/groups/server/utils/groupData.ts', 'utf8')
    expect(view).toContain('if (g.openedAt && !me) return { ...lockedView(g), ...await strangerTrip(g)')
    // Closing it again never brings the names back to strangers
    expect(readFileSync('layers/organisers/server/utils/openTrips.ts', 'utf8')).not.toMatch(/openedAt: null/)
  })
  it('organisers start switched off', () => {
    expect(ORGANISER_RULES.defaults).toEqual({ open: 'off', groupMax: 40, tripsOpen: 10, placesEach: 10, closeDaysBefore: 7, numbersDays: 1, shareBp: 1000 })
  })
})

describe('an organiser\'s ticket (#1072)', () => {
  it('is the design system\'s: no perforation of its own', () => {
    const source = readFileSync(join(__dirname, '../../../layers/organisers/app/components/OrganiserTicket.vue'), 'utf8')
    expect(source).toContain('<DsTicket')
    expect(source).not.toMatch(/dashed/)
  })
})
