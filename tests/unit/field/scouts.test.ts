import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { orgsNamed } from '../../../server/utils/teamGate'
import { isRoleAtLeast, isScoutRole, isTeamRole, roleMay, statement, TEAM_ROLES } from '../../../server/utils/permissions'
import { RESERVED_SLUGS } from '../../../server/utils/orgSlug'
import { areaFor, categoryName, checkProspect, FIRST_CATEGORIES, parsePin, phoneTime, sameProspect, statusAfter, type ScoutArea } from '../../../layers/field/shared/utils/scouts'
import { kindFor, STARTER_KINDS } from '../../../layers/field/shared/utils/starter'
import { SCOUT_ICONS } from '../../../layers/field/app/utils/scoutIcons'

/** Scouts (#1102, D441, D442): who counts as the team, and the rules the server and the phone share */
const root = join(__dirname, '../../..')
const SENCHI = { lat: 6.2036, lng: 0.0893 }
/** Metres north */
const north = (m: number) => ({ lat: SENCHI.lat + m / 111_195, lng: SENCHI.lng })

describe('the scout role', () => {
  it('may do nothing but its own prospects', () => {
    for (const [resource, actions] of Object.entries(statement)) {
      for (const action of actions) expect(roleMay('scout', resource as keyof typeof statement, action), `${resource}.${action}`).toBe(resource === 'prospect')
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
  it('every server file that reads the team says who counts as it, or is here with why it needn\'t', () => {
    const SAYS_WHY: Record<string, string> = {
      'layers/activity/server/utils/activityFeed.ts': 'names the people in the Who filter, for a reader already let in',
      'layers/booking/server/utils/inStayOrders.ts': 'owners and admins only', 'layers/booking/server/utils/sendOnce.ts': 'owners and admins only', 'layers/booking/server/utils/payoutDetails.ts': 'owners and admins only',
      'layers/booking/server/utils/weatherChanges.ts': 'owners and admins only', 'layers/booking/server/utils/weatherPlans.ts': 'owners and admins only', 'layers/catalogue/server/utils/checkReminders.ts': 'owners only',
      'layers/messaging/server/utils/whatsappChats.ts': 'owners and admins only', 'layers/tripdays/server/utils/dayStops.ts': 'has the partner an owner or admin to write to', 'layers/organisers/server/utils/organiserData.ts': 'owners only', 'server/utils/orgApplications.ts': 'owners only', 'server/utils/orgEmail.ts': 'owners and admins only',
      'layers/field/server/utils/scoutAccess.ts': 'the scouts\' own door', 'layers/field/server/utils/scoutOffice.ts': 'lists the scouts, for sys-admins', 'layers/field/server/utils/agreementOffice.ts': 'lists the scouts\' own numbers, for sys-admins', 'layers/field/server/utils/agreement.ts': 'which scouts have no number, for whoever signs for us', 'layers/field/server/api/admin/scouts/people/index.post.ts': 'is this person in already, for sys-admins',
      'server/api/admin/organizations/index.get.ts': 'counts, for sys-admins', 'server/api/org/invitations/[id]/accept.post.ts': 'is this person in already', 'server/api/org/members/[memberId].delete.ts': 'owners and admins remove someone',
      'server/api/org/members/[memberId].patch.ts': 'refuses a scout by isTeamRole', 'server/utils/orgKinds.ts': 'memberRole(), judged by requireOrgAccess()', 'server/utils/requirePermission.ts': 'judged by the role\'s own permissions',
      'server/utils/removeApplicant.ts': 'removes a person with their business', 'server/utils/removeUser.ts': 'removes a person'
    }
    const files = execFileSync('git', ['ls-files', 'server', 'layers'], { cwd: root, encoding: 'utf8' }).split('\n').filter(f => /(^|\/)server\/.*\.ts$/.test(f) && !f.includes('/database/'))
    const readers = files.filter(f => /(?:from|[a-z]+Join)\(member\b|\b(?:from|join) member\b/.test(readFileSync(join(root, f), 'utf8')))
    expect(readers.length).toBeGreaterThan(20)
    expect(readers.filter(f => !readFileSync(join(root, f), 'utf8').includes('onTheTeam') && !SAYS_WHY[f]), 'a query on member that decides who may read adds onTheTeam (docs/code/74-scouts.md)').toEqual([])
    expect(Object.keys(SAYS_WHY).filter(f => !readers.includes(f)), 'no longer reads it').toEqual([])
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
  it('offers the kinds there are (#1109): a new one is taken once the server has said it, a retired one still', () => {
    const wellness = { key: 'wellness', name: 'Wellness', retired: false }
    expect(checkProspect({ ...p, category: 'wellness' })).toEqual({ problem: 'Choose what they offer.' })
    expect(checkProspect({ ...p, category: 'wellness' }, [wellness])).toHaveProperty('fields')
    expect(checkProspect({ ...p, category: 'wellness' }, [{ ...wellness, retired: true }])).toHaveProperty('fields')
    expect([categoryName('water', FIRST_CATEGORIES), categoryName('wellness', FIRST_CATEGORIES)]).toEqual(['On the water', 'Something else'])
  })
  it('lists nine kinds, Places to stay the last (#1318, D486)', () => {
    expect(FIRST_CATEGORIES.map(c => [c.key, c.name])).toEqual([['water', 'On the water'], ['craft', 'Craft'], ['food', 'Food'], ['farm', 'Farm'], ['culture', 'Culture'], ['nature', 'Nature'], ['nightlife', 'Nightlife'], ['play', 'Play'], ['stay', 'Places to stay']])
  })
  it('the first nine are the ones the migrations make', () => {
    const dir = join(root, 'supabase/migrations')
    // The second by its name alone: a number is a count, and changes when a chain is renumbered (D424)
    const stay = readdirSync(dir).find(f => f.endsWith('_places_to_stay_kind.sql'))!
    const sql = ['0152_atlas.sql', stay].map(f => readFileSync(join(dir, f), 'utf8')).join('\n')
    for (const [i, c] of FIRST_CATEGORIES.entries()) expect(sql).toContain(`('${c.key}', '${c.name}', ${i + 1})`)
  })
  it('each of them has a drawing of its own', () => {
    for (const c of FIRST_CATEGORIES) expect(Object.keys(SCOUT_ICONS), c.key).toContain(c.key)
  })
  it('starting from a hotel, guest house or resort, Places to stay is chosen already (#1318)', () => {
    for (const kind of ['tourism.hotel', 'tourism.guest_house', 'tourism.resort']) expect(kindFor(STARTER_KINDS[kind]!.use, FIRST_CATEGORIES), kind).toBe('stay')
    // What else could sell with us doesn't say which kind it is
    for (const use of ['see', 'market'] as const) expect(kindFor(use, FIRST_CATEGORIES), use).toBe('')
    expect(kindFor(undefined, FIRST_CATEGORIES)).toBe('')
  })
  it('chooses only a kind that is offered: not a retired one, nor one a phone hasn\'t heard of; one added by hand under the name counts', () => {
    const eight = FIRST_CATEGORIES.slice(0, 8)
    expect(kindFor('stay', eight)).toBe('')
    expect(kindFor('stay', [...eight, { key: 'stay', name: 'Lodging', retired: true }])).toBe('')
    expect(kindFor('stay', [...eight, { key: 'stay', name: 'Lodging', retired: false }])).toBe('stay')
    expect(kindFor('stay', [...eight, { key: 'places-to-stay', name: 'places to stay', retired: false }])).toBe('places-to-stay')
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
