/** #433, D134: who is old enough to forget, and from when. #133, D210: how long an album is kept */
import { describe, expect, it } from 'vitest'
import { GUEST_RETENTION_MONTHS, MEMORY_RETENTION_MONTHS, memoryExpired, memoryKeptUntil, oldEnough, retentionCutoff } from '../../../layers/booking/shared/utils/retention'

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

describe('memoryKeptUntil (#133, D210)', () => {
  it('is 13 months after the trip\'s last day', () => {
    expect(MEMORY_RETENTION_MONTHS).toBe(13)
    expect(memoryKeptUntil('2027-03-13')).toBe('2028-04-13')
    expect(memoryKeptUntil('2027-12-20')).toBe('2029-01-20')
  })
  it('falls back to the month\'s last day', () => {
    expect(memoryKeptUntil('2027-01-31')).toBe('2028-02-29')
    expect(memoryKeptUntil('2026-12-31')).toBe('2028-01-31')
    expect(memoryKeptUntil('2027-02-28', 12)).toBe('2028-02-28')
  })
  it('is past its day only from the day after', () => {
    expect(memoryExpired('2027-03-13', '2028-04-13')).toBe(false)
    expect(memoryExpired('2027-03-13', '2028-04-14')).toBe(true)
    expect(memoryExpired('2027-03-13', '2027-03-13')).toBe(false)
  })
  it('leaves the first anniversary inside the album', () => {
    expect(memoryKeptUntil('2027-03-13') > '2028-03-13').toBe(true)
  })
})
