/**
 * The trust layer (#136, D166, D167; #194 before it): only checks on file and
 * in date reach guests, each in its kind's own words; required checks stop a
 * product selling; tickets get short badges; water and road stops a safety note.
 */
import { describe, expect, it } from 'vitest'
import { CHECK_KIND_KEYS, CHECK_KINDS, checkBlockers, checkStatus, latestByKind, monthYear, dayMonthYear, ownProductProblems, SAFETY_NOTES, ticketBadges, trustFacts } from '../../../layers/catalogue/shared/utils/trust'

const today = '2026-12-16'
const base = { testedOn: null, needsLicence: false, requiredChecks: [] as string[], checks: [] as { kind: string, expiresOn: string }[] }

describe('checkStatus', () => {
  it('is in date through its last day, runs out soon within 30 days, ran out after', () => {
    expect(checkStatus('2027-02-01', today)).toBe('valid')
    expect(checkStatus('2027-01-15', today)).toBe('expiring') // 30 days on
    expect(checkStatus('2027-01-16', today)).toBe('valid') // 31 days on
    expect(checkStatus(today, today)).toBe('expiring')
    expect(checkStatus('2026-12-15', today)).toBe('expired')
    expect(checkStatus(null, today)).toBe('missing')
    // System → Reminders' days (#660, D271)
    expect(checkStatus('2027-01-15', today, 7)).toBe('valid')
    expect(checkStatus('2026-12-23', today, 7)).toBe('expiring')
  })
})

describe('latestByKind', () => {
  it('a renewal wins: the latest expiry of each kind; unknown kinds are ignored', () => {
    const m = latestByKind([{ kind: 'insurance', expiresOn: '2026-12-01' }, { kind: 'insurance', expiresOn: '2027-12-01' }, { kind: 'fire_report', expiresOn: '2030-01-01' }])
    expect([...m]).toEqual([['insurance', '2027-12-01']])
  })
})

describe('trustFacts', () => {
  it('says nothing that is not on file', () => {
    expect(trustFacts(base, today)).toEqual({ triedOn: null, triedIn: null, checks: [], licence: null, licenceUntil: null, insuranceUntil: null, safety: null })
  })

  it('gives the day and month the host tried it', () => {
    expect(trustFacts({ ...base, testedOn: '2027-01-12' }, today)).toMatchObject({ triedOn: '2027-01-12', triedIn: '2027-01' })
  })

  it('lists checks in date in each kind\'s own words, required first, and leaves out those that ran out', () => {
    const t = trustFacts({
      ...base,
      requiredChecks: ['life_jackets'],
      checks: [{ kind: 'gta_licence', expiresOn: '2027-06-30' }, { kind: 'life_jackets', expiresOn: '2027-03-01' }, { kind: 'insurance', expiresOn: '2026-12-01' }]
    }, today)
    expect(t.checks.map(c => c.kind)).toEqual(['life_jackets', 'gta_licence'])
    expect(t.checks[1]).toEqual({ kind: 'gta_licence', line: 'Licensed by the Ghana Tourism Authority', badge: 'GTA-licensed', until: '2027-06-30', issuer: 'Ghana Tourism Authority' })
    expect(t.insuranceUntil).toBeNull()
  })

  it('keeps v1\'s licence fields from the required licence (D7)', () => {
    const water = { ...base, needsLicence: true, requiredChecks: ['boat_registration', 'insurance'] }
    expect(trustFacts({ ...water, checks: [{ kind: 'boat_registration', expiresOn: '2027-06-30' }, { kind: 'insurance', expiresOn: '2027-05-31' }] }, today))
      .toMatchObject({ licence: 'valid', licenceUntil: '2027-06-30', insuranceUntil: '2027-05-31' })
    expect(trustFacts({ ...water, checks: [{ kind: 'boat_registration', expiresOn: '2026-11-30' }] }, today)).toMatchObject({ licence: 'expired', licenceUntil: null })
    expect(trustFacts({ ...water, checks: [] }, today).licence).toBeNull()
    expect(trustFacts({ ...base, checks: [{ kind: 'gta_licence', expiresOn: '2027-06-30' }] }, today).licence).toBeNull() // needs none
  })

  it('puts a safety note before water and road stops', () => {
    expect(trustFacts({ ...base, requiredChecks: ['boat_registration'] }, today).safety).toBe('water')
    expect(trustFacts({ ...base, partnerType: 'cruise' }, today).safety).toBe('water')
    expect(trustFacts({ ...base, kind: 'transfer' }, today).safety).toBe('road')
    expect(trustFacts({ ...base, requiredChecks: ['vehicle_roadworthy'] }, today).safety).toBe('road')
    expect(trustFacts({ ...base, kind: 'meal', partnerType: 'restaurant' }, today).safety).toBeNull()
  })
})

describe('checkBlockers', () => {
  it('a water or tour product must require insurance and a licence (D7)', () => {
    expect(checkBlockers({ needsLicence: true, requiredChecks: [] }, [], today)).toHaveLength(1)
    expect(checkBlockers({ needsLicence: true, requiredChecks: ['insurance', 'life_jackets'] }, [{ kind: 'insurance', expiresOn: '2027-06-30' }, { kind: 'life_jackets', expiresOn: '2027-06-30' }], today)).toHaveLength(1)
  })

  it('names each required check that is missing or ran out, and passes when all are in date', () => {
    const p = { needsLicence: true, requiredChecks: ['boat_registration', 'insurance'] }
    expect(checkBlockers(p, [{ kind: 'insurance', expiresOn: '2026-12-15' }], today)).toEqual([
      'Not on file for this partner: Boat registration (Ghana Maritime Authority)',
      'Ran out on 2026-12-15: Public liability insurance'
    ])
    expect(checkBlockers(p, [{ kind: 'boat_registration', expiresOn: today }, { kind: 'insurance', expiresOn: '2027-01-01' }], today)).toEqual([])
  })

  it('a product that requires nothing has nothing to block', () => {
    expect(checkBlockers({ needsLicence: false, requiredChecks: [] }, [], today)).toEqual([])
  })
})

describe('ownProductProblems', () => {
  it('a host\'s own product can\'t be a water or tour product (D7)', () => {
    expect(ownProductProblems({ needsLicence: true })).toHaveLength(1)
    expect(ownProductProblems({ needsLicence: false })).toEqual([])
  })
})

describe('ticketBadges', () => {
  it('up to three, the day tried last', () => {
    const checks = trustFacts({ ...base, checks: [{ kind: 'gta_licence', expiresOn: '2027-06-30' }, { kind: 'life_jackets', expiresOn: '2027-06-30' }, { kind: 'insurance', expiresOn: '2027-06-30' }] }, today).checks
    expect(ticketBadges({ checks, triedOn: '2027-01-12' })).toEqual(['GTA-licensed', 'Life jackets for all', 'Tried 12 Jan'])
    expect(ticketBadges({ checks, triedOn: null })).toEqual(['GTA-licensed', 'Life jackets for all', 'Insured'])
    expect(ticketBadges({ checks: [], triedOn: null })).toEqual([])
  })
})

describe('CHECK_KINDS', () => {
  it('match the kinds the database allows', () => {
    expect(Object.keys(CHECK_KINDS)).toEqual([...CHECK_KIND_KEYS])
  })

  it('every guest sentence is short and makes no promise the record can\'t back', () => {
    for (const k of CHECK_KIND_KEYS) {
      expect(CHECK_KINDS[k].line.length).toBeLessThan(70)
      expect(CHECK_KINDS[k].badge.split(' ').length).toBeLessThanOrEqual(4)
      expect(CHECK_KINDS[k].line).not.toMatch(/\b(safe|guarantee|always|we)\b/i)
    }
  })

  it('safety notes advise the guest; they promise nothing about the partner (D166)', () => {
    for (const note of Object.values(SAFETY_NOTES)) {
      expect(note).not.toMatch(/\b(safe|guarantee|always|we|everyone wears|no rush|will)\b/i)
      expect(note).toMatch(/^(Wear|Keep)\b/)
    }
  })

  it('only partner-issued kinds that name their issuer become credentials', () => {
    expect(CHECK_KINDS.food_hygiene.issuer).toBeUndefined()
    expect(CHECK_KINDS.life_jackets.issuer).toBeUndefined()
  })
})

describe('dates', () => {
  it('names the month and the day', () => {
    expect(monthYear('2026-11')).toBe('November 2026')
    expect(monthYear('2027-06-30')).toBe('June 2027')
    expect(dayMonthYear('2027-01-12')).toBe('12 January 2027')
  })
})
