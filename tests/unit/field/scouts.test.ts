import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { orgsNamed } from '../../../server/utils/teamGate'
import { isRoleAtLeast, isScoutRole, isTeamRole, roleMay, statement, TEAM_ROLES } from '../../../server/utils/permissions'
import { RESERVED_SLUGS } from '../../../server/utils/orgSlug'
import { areaFor, checkProspect, parsePin, phoneTime, sameProspect, statusAfter, type ScoutArea } from '../../../layers/field/shared/utils/scouts'

/** Scouts (#1102, D441, D442): who counts as the team, and the rules the server and the phone share */
const root = join(__dirname, '../../..')
const SENCHI = { lat: 6.2036, lng: 0.0893 }
/** Metres north */
const north = (m: number) => ({ lat: SENCHI.lat + m / 111_195, lng: SENCHI.lng })

describe('the scout role', () => {
  it('may do nothing but its own prospects', () => {
    for (const [resource, actions] of Object.entries(statement)) {
      for (const action of actions) expect(roleMay('scout', resource as keyof typeof statement, action), `${resource}.${action}`).toBe(resource === 'prospect' && action !== 'readAll')
    }
  })
  it('isn\'t the team, nor is a role nobody has defined; with a team role as well, it is', () => {
    expect(['owner', 'admin', 'member', 'viewer', 'member,scout', 'scout, admin'].every(isTeamRole)).toBe(true)
    expect(['scout', 'scout,scout', 'scouts', 'Owner', '', null, undefined].some(isTeamRole)).toBe(false)
    expect(isScoutRole('member,scout')).toBe(true)
    expect(isScoutRole('member')).toBe(false)
    expect(isRoleAtLeast('scout', 'viewer')).toBe(false)
  })
  it('the database keeps the same list of team roles', () => {
    const sql = readFileSync(join(root, 'supabase/migrations/0145_scouts.sql'), 'utf8')
    expect(sql).toContain(`ARRAY[${TEAM_ROLES.map(r => `'${r}'`).join(', ')}]`)
  })
  it('an organisation call is about the one it names, else the active one', () => {
    expect(orgsNamed({ query: { organizationSlug: 'x' } }, 'active')).toEqual({ ids: [], slugs: ['x'] })
    expect(orgsNamed({ body: { organizationId: 'a' }, query: { organizationSlug: 'x' } }, 'active')).toEqual({ ids: ['a'], slugs: ['x'] })
    expect(orgsNamed({ body: { data: { organizationId: 'a' } } }, 'active')).toEqual({ ids: ['a'], slugs: [] })
    expect(orgsNamed({}, 'active')).toEqual({ ids: ['active'], slugs: [] })
    expect(orgsNamed({}, null)).toEqual({ ids: [], slugs: [] })
  })
  it('no organisation can take the scouts\' address', () => {
    expect(RESERVED_SLUGS).toContain('scout')
  })
})

describe('the same business', () => {
  const phone = '+233555010203'
  it('the same phone up to the distance, and not past it', () => {
    expect(sameProspect({ ...SENCHI, phone }, { ...north(50), phone }, 50)).toBe(true)
    expect(sameProspect({ ...SENCHI, phone }, { ...north(52), phone }, 50)).toBe(false)
  })
  it('another phone, or none, is never the same one', () => {
    expect(sameProspect({ ...SENCHI, phone }, { ...SENCHI, phone: '+233555010204' }, 50)).toBe(false)
    expect(sameProspect({ ...SENCHI, phone: null }, { ...SENCHI, phone: null }, 50)).toBe(false)
  })
})

describe('the area a pin is in', () => {
  const a = (id: string, at: { lat: number, lng: number }, radiusMetres: number, open = true): ScoutArea => ({ id, name: id, ...at, radiusMetres, open })
  it('the nearest open one, with the edge let in', () => {
    const areas = [a('wide', north(4000), 5000), a('near', north(500), 1000)]
    expect(areaFor(SENCHI, areas, 0)?.id).toBe('near')
    expect(areaFor(SENCHI, [a('near', north(500), 1000, false), areas[0]!], 0)?.id).toBe('wide')
    expect(areaFor(SENCHI, [a('edge', north(1200), 1000)], 0)).toBeNull()
    expect(areaFor(SENCHI, [a('edge', north(1200), 1000)], 300)?.id).toBe('edge')
  })
})

describe('what a scout types', () => {
  const p = { name: ' Senchi  Drums ', category: 'culture', ...SENCHI, contactPhone: '024 123 4567' }
  it('is tidied, and the phone kept one way', () => {
    expect(checkProspect(p)).toEqual({ fields: { name: 'Senchi Drums', category: 'culture', ...SENCHI, contactName: null, contactPhone: '+233241234567', note: null } })
    expect(checkProspect({ ...p, contactPhone: ' ' })).toMatchObject({ fields: { contactPhone: null } })
  })
  it('says what to put right', () => {
    expect(checkProspect({ ...p, name: ' a ' })).toEqual({ problem: 'Give it a name.' })
    expect(checkProspect({ ...p, category: 'toString' })).toEqual({ problem: 'Choose what they offer.' })
    expect(checkProspect({ ...p, lat: 91 })).toEqual({ problem: 'Set the pin.' })
    expect(checkProspect({ ...p, lat: Number.NaN })).toEqual({ problem: 'Set the pin.' })
    expect(checkProspect({ ...p, contactPhone: '0241' })).toMatchObject({ problem: expect.stringContaining('phone number') })
  })
  it('reads a pin as Google Maps copies it', () => {
    expect(parsePin('6.20361, 0.08912')).toEqual({ lat: 6.20361, lng: 0.08912 })
    expect(parsePin('(5.6, -0.19)')).toEqual({ lat: 5.6, lng: -0.19 })
    expect(parsePin('Senchi')).toBeNull()
    expect(parsePin('6.2')).toBeNull()
    expect(parsePin('96.2, 0.1')).toBeNull()
  })
})

describe('visits', () => {
  it('move a prospect on; nobody there changes nothing, and a chat doesn\'t undo a yes', () => {
    expect(statusAfter('found', 'met')).toBe('talking')
    expect(statusAfter('found', 'away')).toBe('found')
    expect(statusAfter('agreed', 'met')).toBe('agreed')
    expect(statusAfter('agreed', 'declined')).toBe('declined')
    expect(statusAfter('declined', 'met')).toBe('talking')
  })
  it('keep the phone\'s time only when it could be true', () => {
    const now = new Date('2027-03-01T12:00:00Z')
    expect(phoneTime('2027-02-27T09:00:00Z', now)?.toISOString()).toBe('2027-02-27T09:00:00.000Z')
    expect(phoneTime('2027-03-01T12:04:00Z', now)).not.toBeNull()
    expect(phoneTime('2027-03-01T13:00:00Z', now)).toBeNull()
    expect(phoneTime('2026-12-01T00:00:00Z', now)).toBeNull()
    expect(phoneTime('yesterday', now)).toBeNull()
    expect(phoneTime(undefined, now)).toBeNull()
  })
})
