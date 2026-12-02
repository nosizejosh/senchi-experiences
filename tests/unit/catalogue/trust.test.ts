import { describe, expect, it } from 'vitest'
import { monthYear, trustFacts } from '../../../layers/catalogue/shared/utils/trust'

const base = { testedOn: null, needsLicence: false, licenceOnFile: false, licenceExpiresOn: null, insuranceExpiresOn: null }
const today = '2026-12-02'

describe('trustFacts (#194)', () => {
  it('says nothing that is not on file', () => {
    expect(trustFacts(base, today)).toEqual({ triedIn: null, licence: null, licenceUntil: null, insuranceUntil: null })
  })

  it('gives the month the host tried it', () => {
    expect(trustFacts({ ...base, testedOn: '2026-11-14' }, today).triedIn).toBe('2026-11')
  })

  it('reads a licence as valid, on file without a date, or expired', () => {
    expect(trustFacts({ ...base, needsLicence: true, licenceOnFile: true, licenceExpiresOn: '2027-06-30' }, today)).toMatchObject({ licence: 'valid', licenceUntil: '2027-06-30' })
    expect(trustFacts({ ...base, needsLicence: true, licenceOnFile: true, licenceExpiresOn: today }, today)).toMatchObject({ licence: 'valid' })
    expect(trustFacts({ ...base, needsLicence: true, licenceOnFile: true }, today)).toMatchObject({ licence: 'on_file', licenceUntil: null })
    expect(trustFacts({ ...base, needsLicence: true, licenceOnFile: true, licenceExpiresOn: '2026-11-30' }, today)).toMatchObject({ licence: 'expired', licenceUntil: null })
  })

  it('ignores a licence for products that need none, and one not on file', () => {
    expect(trustFacts({ ...base, licenceOnFile: true, licenceExpiresOn: '2027-06-30' }, today).licence).toBeNull()
    expect(trustFacts({ ...base, needsLicence: true, licenceExpiresOn: '2027-06-30' }, today).licence).toBeNull()
  })

  it('shows insurance only while it is valid', () => {
    expect(trustFacts({ ...base, insuranceExpiresOn: '2027-01-31' }, today).insuranceUntil).toBe('2027-01-31')
    expect(trustFacts({ ...base, insuranceExpiresOn: '2026-12-01' }, today).insuranceUntil).toBeNull()
  })
})

describe('monthYear', () => {
  it('names the month', () => {
    expect(monthYear('2026-11')).toBe('November 2026')
    expect(monthYear('2027-06-30')).toBe('June 2027')
  })
})
