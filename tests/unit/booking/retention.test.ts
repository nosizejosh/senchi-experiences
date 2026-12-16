/** #433, D134: who is old enough to forget, and from when */
import { describe, expect, it } from 'vitest'
import { GUEST_RETENTION_MONTHS, oldEnough, retentionCutoff } from '../../../layers/booking/shared/utils/retention'

describe('retentionCutoff', () => {
  it('is the same day 24 months back', () => {
    expect(GUEST_RETENTION_MONTHS).toBe(24)
    expect(retentionCutoff('2029-01-01')).toBe('2027-01-01')
    expect(retentionCutoff('2029-03-15')).toBe('2027-03-15')
  })
  it('falls back to the month\'s last day', () => {
    expect(retentionCutoff('2030-02-28', 24)).toBe('2028-02-28')
    expect(retentionCutoff('2028-02-29')).toBe('2026-02-28')
    expect(retentionCutoff('2029-05-31', 3)).toBe('2029-02-28')
  })
  it('crosses year ends', () => {
    expect(retentionCutoff('2029-01-10', 13)).toBe('2027-12-10')
  })
})

describe('oldEnough', () => {
  const cutoff = '2027-01-01'
  it('needs every trip day and sign-up before the cutoff', () => {
    expect(oldEnough({ lastDays: ['2026-03-01', '2026-12-31'], signupDays: ['2026-01-05'], live: false }, cutoff)).toBe(true)
    expect(oldEnough({ lastDays: ['2026-03-01', '2027-01-01'], signupDays: [], live: false }, cutoff)).toBe(false)
    expect(oldEnough({ lastDays: ['2026-03-01'], signupDays: ['2027-06-01'], live: false }, cutoff)).toBe(false)
  })
  it('never while something is still open, and not with nothing at all', () => {
    expect(oldEnough({ lastDays: ['2025-01-01'], signupDays: [], live: true }, cutoff)).toBe(false)
    expect(oldEnough({ lastDays: [], signupDays: [], live: false }, cutoff)).toBe(false)
  })
})
