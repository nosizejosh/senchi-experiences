import { describe, expect, it } from 'vitest'
import { consentTime } from '../../../layers/themes/server/utils/consentTime'

describe('a sign-up sent later keeps the time the guest agreed (D150)', () => {
  const now = new Date('2026-12-16T10:00:00Z')
  it('the phone\'s time, up to a day back', () => {
    expect(consentTime('2026-12-15T18:30:00Z', now).toISOString()).toBe('2026-12-15T18:30:00.000Z')
    expect(consentTime('2026-12-16T10:03:00Z', now).toISOString()).toBe('2026-12-16T10:00:00.000Z')
  })
  it('now, when it is missing, older than a day, ahead of us, or not a time', () => {
    for (const t of [undefined, '2026-12-15T09:59:00Z', '2026-12-16T10:10:00Z', 'yesterday']) expect(consentTime(t, now)).toBe(now)
  })
})
