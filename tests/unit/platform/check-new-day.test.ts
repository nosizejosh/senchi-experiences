/**
 * A check that needs one day throughout waits for the next when midnight is
 * close (#1051, #1053): scripts/lib/new-day.mjs.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
// @ts-expect-error plain JavaScript, shared with the check scripts
import { sameDayFor } from '../../../scripts/lib/new-day.mjs'

describe('sameDayFor (scripts/lib/new-day.mjs)', () => {
  afterEach(() => vi.useRealTimers())
  const at = (time: string) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(`2026-12-30T${time}Z`))
    vi.spyOn(console, 'log').mockImplementation(() => {})
    let done = false
    void sameDayFor(3).then(() => { done = true })
    return async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms)
      return done
    }
  }

  it('goes straight on with enough of the day left, just after midnight too', async () => {
    expect(await at('12:00:00.000')(0)).toBe(true)
    expect(await at('23:56:59.000')(0)).toBe(true)
    expect(await at('00:00:00.000')(0)).toBe(true)
  })

  it('with less than that left, waits until the new day has begun', async () => {
    const after = at('23:58:00.000')
    expect(await after(120_000)).toBe(false)
    expect(await after(1_000)).toBe(true)
    expect(new Date().toISOString()).toBe('2026-12-31T00:00:01.000Z')
  })
})
