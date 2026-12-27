import { describe, expect, it } from 'vitest'
import { clockAt, untilClearOfMidnight } from '../../../scripts/lib/money-test.mjs'

/** The check scripts' dates at fixed hours: two of them failed only around midnight (#1051, #1053) */
const at = (iso: string) => Date.parse(iso)
const MIN = 60_000

describe('the clocks of the check scripts', () => {
  it('a stop 23 hours 40 minutes ahead is that far ahead at every hour (#1053)', () => {
    for (const now of ['2026-12-27T00:05:00Z', '2026-12-27T00:18:00Z', '2026-12-27T00:20:00Z', '2026-12-27T12:00:00Z', '2026-12-27T23:59:00Z']) {
      const { date, time } = clockAt((24 * 60 - 20) * MIN, at(now))
      expect((at(`${date}T${time}:00Z`) - at(now)) / MIN, now).toBe(24 * 60 - 20)
    }
    expect(clockAt((24 * 60 - 20) * MIN, at('2026-12-27T00:05:00Z'))).toEqual({ date: '2026-12-27', time: '23:45' })
  })
  it('waits for the new day only when too little of this one is left (#1051)', () => {
    expect(untilClearOfMidnight(5, at('2026-12-26T12:00:00Z'))).toBe(0)
    expect(untilClearOfMidnight(5, at('2026-12-26T23:54:59Z'))).toBe(0)
    expect(untilClearOfMidnight(5, at('2026-12-26T00:00:00Z'))).toBe(0)
    const now = at('2026-12-26T23:59:25Z')
    expect(new Date(now + untilClearOfMidnight(5, now)).toISOString()).toBe('2026-12-27T00:00:02.000Z')
  })
})
