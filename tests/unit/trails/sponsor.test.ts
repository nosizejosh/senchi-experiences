import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanPlaces, namesSponsor, reportWords, SPONSOR_PLACES, sponsorOn, sponsorProblems, sponsorReport, withClips, tidySponsor, type SponsorInput } from '../../../layers/trails/shared/utils/sponsor'
import { SPONSOR_RULES } from '../../../layers/trails/shared/utils/sponsorRules'
import { BRAND_START, brandProblems, tidyBrand } from '../../../layers/themes/shared/utils/hostBrand'

const good: SponsorInput = { kind: 'mall', name: 'Hill Road Mall', line: 'Open every day, 9 to 9', logoUrl: 'https://cdn.example.com/logo.png' }
const says = (more: Partial<SponsorInput>) => sponsorProblems(tidySponsor({ ...good, ...more }))

describe('a sponsor\'s words and logo (#1114, D304)', () => {
  it('an ordinary one passes, with or without a line and a logo', () => {
    expect(says({})).toEqual([])
    expect(says({ line: '', logoUrl: null })).toEqual([])
  })
  it.each(['http://cdn.example.com/logo.png', 'javascript:alert(1)', 'data:image/png;base64,AAAA', '/media/../secret', 'https://x.test/' + 'a'.repeat(600), 'logo.png'])('a logo a host\'s brand may not have, a sponsor may not: %s', (logoUrl) => {
    const host = brandProblems(tidyBrand({ ...BRAND_START, logoUrl })).filter(p => p.field === 'logoUrl')
    expect(host).toHaveLength(1)
    expect(says({ logoUrl })).toEqual([{ field: 'logoUrl', message: host[0]!.message }])
  })
  it.each([
    ['Kasapreko', []], ['Ga East Municipal Assembly', []], ['Nana Yaa\'s & Sons', []], ['Café Kwae', []], ['Ɛdwom Radio 99.7', []], ['Senchi 1957', []],
    ['X', ['name']], ['visit hillroad.com', ['name']], ['www.hillroad', ['name']], ['Call 024 777 0001', ['name']], ['+233 24 777 0001', ['name']], ['me@mall.gh', ['name']], ['<b>Mall</b>', ['name']], ['Mall {x}', ['name']]
  ] as Array<[string, string[]]>)('a name: %s', (name, fields) => expect(says({ name }).map(p => p.field)).toEqual(fields))
  it.each(['Shop at hillroad.shop', 'WhatsApp 0247770001', 'https://hillroad.example', 'a'.repeat(81)])('a line that is an address, a number or too long: %s', line => expect(says({ line }).map(p => p.field)).toEqual(['line']))
  it('a kind that isn\'t one, a prototype\'s name too', () => {
    expect(says({ kind: 'person' }).map(p => p.field)).toEqual(['kind'])
    expect(says({ kind: 'constructor' }).map(p => p.field)).toEqual(['kind'])
  })
  it('its name in a product\'s name is found however it is typed, and not inside another word', () => {
    expect(namesSponsor('The HILL-ROAD  Mall hunt', 'Hill Road Mall')).toBe(true)
    expect(namesSponsor('Cafe Kwae hunt', 'Café Kwae')).toBe(true)
    expect(namesSponsor('Hill Town Hunt', 'Hill Road Mall')).toBe(false)
    expect(namesSponsor('The Shellfish hunt', 'Shell')).toBe(false)
  })
})

describe('where its name goes', () => {
  const s = { enabled: true, places: ['cards' as const], name: 'Hill Road Mall', line: null, logoUrl: null }
  it('only the places chosen, only while it and the switch are on', () => {
    expect(SPONSOR_RULES.defaults.open).toBe('off')
    expect(sponsorOn('cards', s, true)).toEqual({ name: 'Hill Road Mall', line: null, logo: null })
    expect(sponsorOn('lobby', s, true)).toBeNull()
    expect(sponsorOn('cards', s, false)).toBeNull()
    expect(sponsorOn('cards', { ...s, enabled: false }, true)).toBeNull()
    expect(sponsorOn('cards', null, true)).toBeNull()
  })
  it('a place whose screen isn\'t drawn, or that isn\'t one, is refused', () => {
    for (const p of SPONSOR_PLACES) expect(cleanPlaces([p.key]), p.key).toEqual(p.ready ? [p.key] : null)
    for (const bad of [[], ['receipt'], ['cards', 'receipt'], 'cards', null, [1]]) expect(cleanPlaces(bad)).toBeNull()
  })
  it('no receipt, invoice, message or booking knows a sponsor', () => {
    const files = ['layers/booking', 'layers/messaging', 'layers/payments', 'layers/activity/server'].flatMap(d => (readdirSync(d, { recursive: true }) as string[]).filter(f => /\.(ts|vue)$/.test(f) && !f.includes('node_modules')).map(f => join(d, f)))
    expect(files.some(f => f.endsWith(join('shared', 'utils', 'receipt.ts')))).toBe(true)
    // `medium: sponsor` and the pipeline's kind of lead are other things: what is looked for is this table and its functions
    const knows = files.filter(f => /huntSponsor|hunt_sponsor|schema\/sponsor|utils\/sponsor|\bsponsor(Of|On|Page|Mark)\b/i.test(readFileSync(f, 'utf8')))
    expect(knows).toEqual([])
    const news = readFileSync('layers/trails/shared/utils/huntTicket.ts', 'utf8')
    expect(news).not.toMatch(/from '\.\/sponsor'/)
  })
})

describe('the report counts, and nothing else', () => {
  const r = { finishPercent: 100, reportFrom: 5 }
  const teams = [{ players: 4, finds: 8 }, { players: 3, finds: 7 }, { players: 3, finds: 0 }]
  it('players who said yes, and those whose team found them all', () => {
    expect(sponsorReport({ calledOff: false, treasures: 8, teams, clips: null }, r)).toEqual({ held: true, few: false, players: 10, finishers: 4, clips: null })
    expect(sponsorReport({ calledOff: false, treasures: 8, teams, clips: null }, { ...r, finishPercent: 80 }).finishers).toBe(7)
    expect(sponsorReport({ calledOff: false, treasures: 8, teams, clips: null }, { ...r, finishPercent: 25 }).finishers).toBe(7)
  })
  it('one or two who finished, or who didn\'t, could be named: that number is left out', () => {
    const says = (a: number, b: number) => sponsorReport({ calledOff: false, treasures: 8, teams: [{ players: a, finds: 8 }, { players: b, finds: 0 }], clips: null }, r).finishers
    expect([says(5, 1), says(4, 2), says(1, 5), says(3, 3), says(6, 0), says(0, 6)]).toEqual([null, null, null, 3, 6, 0])
    expect(reportWords('Sat 13 Mar', { held: true, few: false, players: 6, finishers: null, clips: null })[2]).toBe('Finished it: not given, since the number would say who')
  })
  it('too few to say, whatever the setting is stored as', () => {
    const few = { held: true, few: true, players: null, finishers: null, clips: null }
    expect(sponsorReport({ calledOff: false, treasures: 8, teams: teams.slice(0, 1), clips: 2 }, r)).toEqual(few)
    expect(sponsorReport({ calledOff: false, treasures: 8, teams: [{ players: 2, finds: 8 }], clips: 1 }, { ...r, reportFrom: 0 })).toEqual(few)
  })
  it('its clips are as they stand when it is read, and given only where the rest is (#1337)', () => {
    const r1 = sponsorReport({ calledOff: false, treasures: 8, teams, clips: null }, r)
    expect(withClips(r1, 7)).toEqual({ ...r1, clips: 7 })
    expect(withClips(r1, null)!.clips).toBeNull()
    for (const quiet of [sponsorReport({ calledOff: false, treasures: 8, teams: teams.slice(0, 1), clips: null }, r), sponsorReport({ calledOff: true, treasures: 8, teams, clips: null }, r)]) expect(withClips(quiet, 7)!.clips).toBeNull()
    expect(withClips(null, 7)).toBeNull()
  })
  it('clips nobody counted are said to be that, never 0', () => {
    const words = reportWords('Sat 13 Mar', sponsorReport({ calledOff: false, treasures: 8, teams, clips: null }, r))
    expect(words).toEqual(['The hunt you sponsored, Sat 13 Mar', 'Players: 10', 'Finished it: 4', 'Clips shared: not counted'])
    expect(reportWords('d', sponsorReport({ calledOff: false, treasures: 8, teams, clips: 0 }, r)).at(-1)).toBe('Clips shared: 0')
  })
  it('a hunt called off has nothing to count', () => {
    expect(reportWords('d', sponsorReport({ calledOff: true, treasures: 8, teams, clips: null }, r))[1]).toBe('It was called off, so there is nothing to count.')
  })
  it('the query adds people up in the database and reads nobody', () => {
    const code = readFileSync('layers/trails/server/utils/sponsorData.ts', 'utf8')
    const q = code.slice(code.indexOf('export async function makeReports'), code.indexOf('export interface SponsorForAdmin'))
    expect(q).toContain('count(*)')
    expect(code).not.toMatch(/groupMember|group_member|firstName|first_name|phone|email|memberId|member_id/)
  })
})
