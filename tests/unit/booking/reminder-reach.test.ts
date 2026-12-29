import { describe, expect, it } from 'vitest'
import { REFUSED_TRY_HOURS, refusedMayStillGo, reminderReach, type ReminderRow } from '../../../layers/booking/shared/utils/reminderReach'

/**
 * What the organisers read beside someone who hasn't paid (#1004, D421): a
 * reminder that was refused until its tries ended is no longer "reached".
 */
const NOW = new Date('2027-01-10T12:00:00Z')
const ago = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000)
const row = (status: string, hoursAgo: number, round = 'start', payerId = 'kwame'): ReminderRow => ({ payerId, round, status, createdAt: ago(hoursAgo) })
const reach = (...rows: ReminderRow[]) => {
  const r = reminderReach(rows, NOW)
  return { reminded: r.at.get('kwame') ?? null, unreachable: r.unreachable.has('kwame') }
}

describe('reminderReach: the row beside a payer (#1004, D421)', () => {
  it('a refused round still being tried says nothing yet', () => {
    expect(reach(row('failed', 0.1))).toEqual({ reminded: null, unreachable: false })
    expect(reach(row('failed', REFUSED_TRY_HOURS - 0.01))).toEqual({ reminded: null, unreachable: false })
  })

  it('once its six hours of tries are over, I can\'t reach them', () => {
    expect(reach(row('failed', REFUSED_TRY_HOURS))).toEqual({ reminded: null, unreachable: true })
    expect(reach(row('failed', 30), row('failed', 7, 'last'))).toEqual({ reminded: null, unreachable: true })
  })

  it('a later round being tried, or an organiser\'s Remind refused just now, takes that back', () => {
    expect(reach(row('failed', 30), row('failed', 1, 'last'))).toEqual({ reminded: null, unreachable: false })
    expect(reach(row('failed', 30), row('failed', 0, 'nudge:1'))).toEqual({ reminded: null, unreachable: false })
  })

  it('an organiser\'s refused Remind that nobody tried again ends the same way', () => {
    expect(reach(row('no_address', 30), row('failed', 7, 'nudge:1'))).toEqual({ reminded: null, unreachable: true })
  })

  it('one that went, was held or is being sent is "Reminded", whatever was refused before', () => {
    for (const went of ['sent', 'held', 'sending']) {
      expect(reach(row('failed', 30), row(went, 2, 'nudge:1'))).toEqual({ reminded: ago(2), unreachable: false })
    }
    expect(reach(row('sent', 30), row('sent', 2, 'last')).reminded).toEqual(ago(2))
  })

  it('no route or no address is a dead end at once, as before', () => {
    expect(reach(row('not_configured', 0))).toEqual({ reminded: null, unreachable: true })
    expect(reach(row('no_address', 0))).toEqual({ reminded: null, unreachable: true })
    expect(reach(row('not_configured', 0), row('sent', 0, 'start'))).toEqual({ reminded: NOW, unreachable: false })
  })

  it('each payer by their own rows, and nobody with none', () => {
    const r = reminderReach([row('failed', 9, 'start', 'esi'), row('sent', 1, 'start', 'kwame')], NOW)
    expect([...r.unreachable]).toEqual(['esi'])
    expect([...r.at.keys()]).toEqual(['kwame'])
    expect(reminderReach([], NOW).unreachable.size).toBe(0)
  })

  it('the sweep and the row use the same six hours', () => {
    expect(REFUSED_TRY_HOURS).toBe(6)
    expect(refusedMayStillGo(ago(5.99), NOW)).toBe(true)
    expect(refusedMayStillGo(ago(6), NOW)).toBe(false)
  })
})
