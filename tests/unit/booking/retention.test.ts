/** #433, D134: who is old enough to forget, and from when. #133, D210: how long an album is kept */
import { describe, expect, it } from 'vitest'
import { memoryExpired, memoryKeptUntil, oldEnough, retentionCutoff } from '../../../layers/booking/shared/utils/retention'

describe('retentionCutoff', () => {
  it('is the same day 24 months back', () => {
    expect(retentionCutoff('2029-01-01', 24)).toBe('2027-01-01')
    expect(retentionCutoff('2029-03-15', 24)).toBe('2027-03-15')
  })
  it('falls back to the month\'s last day', () => {
    expect(retentionCutoff('2030-02-28', 24)).toBe('2028-02-28')
    expect(retentionCutoff('2028-02-29', 24)).toBe('2026-02-28')
    expect(retentionCutoff('2029-05-31', 3)).toBe('2029-02-28')
  })
  it('crosses year ends', () => {
    expect(retentionCutoff('2029-01-10', 13)).toBe('2027-12-10')
  })
})

describe('oldEnough', () => {
  const today = '2029-01-01'
  const did = (day: string, months = 24, live = false) => ({ day, months, live })
  it('needs every trip day and sign-up past its months', () => {
    expect(oldEnough([did('2026-03-01'), did('2026-12-31'), did('2026-01-05')], today)).toBe(true)
    expect(oldEnough([did('2026-03-01'), did('2027-01-01')], today)).toBe(false)
    expect(oldEnough([did('2026-03-01'), did('2027-06-01')], today)).toBe(false)
  })
  it('keeps each thing the months it was given under (#664, D282)', () => {
    // A shorter period since: what was given under 24 months still has its 24
    expect(oldEnough([did('2027-06-01', 24)], today)).toBe(false)
    expect(oldEnough([did('2027-06-01', 12)], today)).toBe(true)
    // A longer one since: the old trip isn't kept longer by itself, but the new one keeps the guest
    expect(oldEnough([did('2026-12-31', 24)], today)).toBe(true)
    expect(oldEnough([did('2026-12-31', 24), did('2026-12-31', 36)], today)).toBe(false)
  })
  it('never while something is still open, and not with nothing at all', () => {
    expect(oldEnough([did('2025-01-01'), did('2025-01-01', 24, true)], today)).toBe(false)
    expect(oldEnough([], today)).toBe(false)
  })
})

describe('memoryKeptUntil (#133, D210)', () => {
  it('is 13 months after the trip\'s last day', () => {
    expect(memoryKeptUntil('2027-03-13', 13)).toBe('2028-04-13')
    expect(memoryKeptUntil('2027-12-20', 13)).toBe('2029-01-20')
  })
  it('falls back to the month\'s last day', () => {
    expect(memoryKeptUntil('2027-01-31', 13)).toBe('2028-02-29')
    expect(memoryKeptUntil('2026-12-31', 13)).toBe('2028-01-31')
    expect(memoryKeptUntil('2027-02-28', 12)).toBe('2028-02-28')
  })
  it('is past its day only from the day after', () => {
    expect(memoryExpired('2027-03-13', '2028-04-13', 13)).toBe(false)
    expect(memoryExpired('2027-03-13', '2028-04-14', 13)).toBe(true)
    expect(memoryExpired('2027-03-13', '2027-03-13', 13)).toBe(false)
  })
  it('leaves the first anniversary inside the album', () => {
    expect(memoryKeptUntil('2027-03-13', 13) > '2028-03-13').toBe(true)
  })
})
