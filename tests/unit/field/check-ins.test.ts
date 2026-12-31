import { describe, expect, it } from 'vitest'
import { backByFrom, byOurClock, checkCheckIn, missedAt, offeredBack, timeWords } from '../../../layers/field/shared/utils/checkIns'

/** A scout's day out (#1108, D496). Days and times are Ghana's */
const c = { going: ' Atimpoku,  then Dodi ', phone: '024 123 4567', where: null, at: '2026-12-31T08:00:00Z', backBy: '2026-12-31T18:00:00Z' }

describe('checking in', () => {
  it('is tidied, with one way to write a number', () => {
    expect(checkCheckIn(c)).toEqual({ fields: { going: 'Atimpoku, then Dodi', phone: '+233241234567', where: null } })
  })
  it('says what to put right', () => {
    const said = (x: Partial<typeof c>) => (checkCheckIn({ ...c, ...x }) as { problem?: string }).problem
    expect(said({ going: ' ' })).toBe('Say where you are going.')
    expect(said({ phone: '12' })).toContain('Give a number')
    expect(said({ backBy: '' })).toContain('later than now')
    expect(said({ backBy: c.at })).toContain('later than now')
    expect(said({ backBy: '2027-01-01T08:01:00Z' })).toBe('Check in for 24 hours at most.')
  })
})

describe('the time back', () => {
  const at = (s: string) => new Date(`2026-12-31T${s}:00Z`)
  it('is today, or tomorrow once it has passed', () => {
    expect(backByFrom('18:00', at('08:00'))?.toISOString()).toBe('2026-12-31T18:00:00.000Z')
    expect(backByFrom('01:30', at('22:00'))?.toISOString()).toBe('2027-01-01T01:30:00.000Z')
    expect(backByFrom('25:00', at('08:00'))).toBeNull()
  })
  it('starts at the setting, or two hours from now when that is near or gone', () => {
    expect(offeredBack(1080, at('08:00'))).toBe('18:00')
    expect(offeredBack(1080, at('17:20'))).toBe('19:30')
    expect(offeredBack(1080, at('23:10'))).toBe('01:15')
    // Whatever it offers can be sent as it is
    for (let m = 0; m < 1440; m += 7) {
      const now = new Date(Date.UTC(2026, 11, 31, 0, m))
      const back = backByFrom(offeredBack(1080, now), now)!
      expect(back.getTime() - now.getTime(), String(m)).toBeGreaterThanOrEqual(3_600_000)
      expect('fields' in checkCheckIn({ ...c, at: now.toISOString(), backBy: back.toISOString() }), String(m)).toBe(true)
    }
  })
  it('somebody is called after the grace: from then, or from when their check-in reached us', () => {
    expect(missedAt(at('18:00'), at('08:00'), 30)).toEqual(at('18:30'))
    // No signal all day: the phone sends both at 19:00, and the check-out has time to follow
    expect(missedAt(at('18:00'), at('19:00'), 30)).toEqual(at('19:30'))
  })
  it('is by our clock: a phone a day ahead is out for as long as it said, from now', () => {
    expect(byOurClock({ at: c.at, backBy: c.backBy }, at('09:00'))).toEqual({ inAt: at('08:00'), backBy: at('18:00') })
    expect(byOurClock({ at: '2027-01-01T08:00:00Z', backBy: '2027-01-01T18:00:00Z' }, at('08:00'))).toEqual({ inAt: at('08:00'), backBy: at('18:00') })
  })
  it('in words', () => {
    expect(timeWords('2026-12-31T18:00:00Z', at('08:00'))).toBe('18:00')
    expect(timeWords('2027-01-01T01:30:00Z', at('22:00'))).toBe('tomorrow, 01:30')
    expect(timeWords('2026-12-30T18:00:00Z', at('08:00'))).toBe('yesterday, 18:00')
    expect(timeWords('2026-12-24T18:00:00Z', at('08:00'))).toBe('24 Dec, 18:00')
  })
})
