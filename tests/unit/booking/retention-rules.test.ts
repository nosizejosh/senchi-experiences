/** #664, D282: how long data is kept, as settings; the notice's version; what was given before a change keeps its period */
import { describe, expect, it } from 'vitest'
import { checkRules, eraAt } from '../../../layers/shared/shared/utils/ruleSettings'
import { periodsOfVersion, periodWords, PRIVACY_QUOTES, privacyVersion, RETENTION_DEFAULTS, RETENTION_RULES } from '../../../layers/booking/shared/utils/retentionRules'
import { PLACE_COMPANY_IDS } from '../../../layers/catalogue/shared/utils/places'
import { PRIVACY_VERSION, versionFor } from '../../../layers/themes/shared/utils/wording'

describe('the periods', () => {
  it('default to what the site kept before they were settings', () => {
    expect(RETENTION_DEFAULTS).toEqual({ guestMonths: 24, albumMonths: 13, planDays: 60, linkDays: 60, linkMinDays: 14, conciergeDays: 30, evidenceUnusedDays: 2, evidenceReviewedDays: 60, prospectMonths: 12, prospectNoMonths: 6 })
  })
  it.each([['guestMonths', 11], ['guestMonths', 37], ['albumMonths', 12], ['planDays', 29], ['linkDays', 29], ['linkMinDays', 6], ['conciergeDays', 6], ['conciergeDays', 61], ['evidenceUnusedDays', 0], ['evidenceReviewedDays', 29], ['prospectMonths', 2], ['prospectMonths', 25], ['prospectNoMonths', 0], ['prospectNoMonths', 13]])('refuses %s at %i', (key, value) => {
    expect(checkRules(RETENTION_RULES, { ...RETENTION_DEFAULTS, [key]: value })).toHaveProperty('error')
  })
  it('says one and many', () => {
    expect([periodWords(1, 'day'), periodWords(24, 'month')]).toEqual(['1 day', '24 months'])
  })
})

describe('the privacy notice\'s version', () => {
  it('is the words\' own at the defaults, and another for each period it says', () => {
    expect(privacyVersion(RETENTION_DEFAULTS)).toBe(PRIVACY_VERSION)
    const versions = PRIVACY_QUOTES.map(k => privacyVersion({ ...RETENTION_DEFAULTS, [k]: Number(RETENTION_DEFAULTS[k]) + 1 }))
    expect(new Set([PRIVACY_VERSION, ...versions]).size).toBe(PRIVACY_QUOTES.length + 1)
    for (const v of versions) expect(v).toMatch(new RegExp(`^${PRIVACY_VERSION}-[0-9a-f]{8}$`))
  })
  it('names the periods a sign-up agreed to, whatever words the release had', () => {
    const short = { ...RETENTION_DEFAULTS, guestMonths: 12 }
    const eras = [{ rules: RETENTION_DEFAULTS }, { rules: short }, { rules: { ...RETENTION_DEFAULTS, guestMonths: 36 } }]
    expect(periodsOfVersion(eras, PRIVACY_VERSION)?.guestMonths).toBe(24)
    expect(periodsOfVersion(eras, privacyVersion(short))?.guestMonths).toBe(12)
    expect(periodsOfVersion(eras, 'privacy-2026-12-15-0123abcd')?.guestMonths).toBe(24)
    expect(periodsOfVersion(eras, `privacy-2026-12-15-0123abcd${privacyVersion(short).slice(-9)}`)?.guestMonths).toBe(12)
    expect([periodsOfVersion(eras, null), periodsOfVersion(eras, 'privacy-2026-12-15-0123abcd-ffffffff'), periodsOfVersion(eras, 'old')]).toEqual([null, null, null])
  })
  it('still names the periods of a version from before it said how long a business is kept (#1139)', () => {
    // As it was made then: twelve months for guests, and no word about businesses
    const before = versionFor('privacy-2026-12-15-0123abcd', { guestMonths: 12, albumMonths: 13, planDays: 60, linkDays: 60, linkMinDays: 14, conciergeDays: 30 }, { guestMonths: 24 })
    const eras = [{ rules: RETENTION_DEFAULTS }, { rules: { ...RETENTION_DEFAULTS, guestMonths: 12 } }]
    expect(periodsOfVersion(eras, before)?.guestMonths).toBe(12)
  })
  it('is another for each map company, and still names the periods agreed to (D468)', () => {
    const short = { ...RETENTION_DEFAULTS, guestMonths: 12 }
    expect(privacyVersion(RETENTION_DEFAULTS, null)).toBe(PRIVACY_VERSION)
    expect(privacyVersion(RETENTION_DEFAULTS, 'google')).toBe(`${PRIVACY_VERSION}-google`)
    expect(privacyVersion(short, 'mapbox')).toBe(`${privacyVersion(short)}-mapbox`)
    const eras = [{ rules: RETENTION_DEFAULTS }, { rules: short }]
    for (const c of PLACE_COMPANY_IDS) expect([RETENTION_DEFAULTS, short].map(r => periodsOfVersion(eras, privacyVersion(r, c))?.guestMonths), c).toEqual([24, 12])
    expect(periodsOfVersion(eras, `${PRIVACY_VERSION}-nobody`)).toBeNull()
  })
  it('doesn\'t move with testers\' screenshots, which it doesn\'t mention', () => {
    expect(privacyVersion({ ...RETENTION_DEFAULTS, evidenceUnusedDays: 5, evidenceReviewedDays: 90 })).toBe(PRIVACY_VERSION)
  })
})

describe('eraAt: the rules something was made under', () => {
  const at = (d: string) => new Date(`${d}T12:00:00Z`)
  const eras = [{ from: null, to: at('2027-03-01'), rules: 'first' }, { from: at('2027-03-01'), to: at('2027-05-01'), rules: 'second' }, { from: at('2027-05-01'), to: null, rules: 'third' }]
  it('finds the era, a change counting from its own moment', () => {
    expect(['2026-01-01', '2027-02-28', '2027-03-01', '2027-04-30', '2027-05-01', '2030-01-01'].map(d => eraAt(eras, at(d)))).toEqual(['first', 'first', 'second', 'second', 'third', 'third'])
  })
})
