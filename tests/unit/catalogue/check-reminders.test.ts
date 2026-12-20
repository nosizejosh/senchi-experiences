/**
 * Reminders before a partner's check runs out (#518, D189). Expected values
 * are written out by hand, not recomputed with the code under test.
 */
import { describe, expect, it } from 'vitest'
import { reminderKey, reminderMessage, remindersFor, whenText, type DueCheck } from '../../../layers/catalogue/shared/utils/checkReminders'

const TODAY = '2027-01-10'
const check = (expiresOn: string, o: Partial<DueCheck> = {}): DueCheck => ({
  partnerId: 'p-dodi', partnerName: 'Dodi World', kind: 'insurance', label: 'Public liability insurance', expiresOn,
  products: [{ id: 'a', name: 'Dodi Island cruise', status: 'published' }], stopsAfter: 3, ...o
})
const stages = (expiresOn: string) => remindersFor(check(expiresOn), TODAY).map(r => r.stage)

describe('which reminder a check has earned', () => {
  it('is warned from 30 days before its last day, not before', () => {
    expect(stages('2027-02-10')).toEqual([]) // 31 days left
    expect(stages('2027-02-09')).toEqual(['warn']) // 30 days left
    expect(stages('2027-01-11')).toEqual(['warn']) // tomorrow
  })

  it('is told on the day it runs out, and only then, not warned as well', () => {
    expect(stages('2027-01-10')).toEqual(['day'])
  })

  it('is still told on the day for 3 days after, in case the job was down, then never by email', () => {
    expect(stages('2027-01-07')).toEqual(['day'])
    expect(stages('2027-01-06')).toEqual([])
  })

  it('keys each stage by partner, check and last day, so a renewal (a new last day) earns its own two', () => {
    expect(reminderKey('warn', check('2027-02-01'))).toBe('warn:p-dodi:insurance:2027-02-01')
    expect(reminderKey('day', check('2027-02-01'))).toBe('day:p-dodi:insurance:2027-02-01')
    expect(reminderKey('warn', check('2028-02-01'))).toBe('warn:p-dodi:insurance:2028-02-01')
  })
})

describe('what it says when', () => {
  it('counts the days', () => {
    expect(whenText('2027-02-09', TODAY)).toBe('runs out in 30 days (on 2027-02-09)')
    expect(whenText('2027-01-11', TODAY)).toBe('runs out in 1 day (on 2027-01-11)')
    expect(whenText('2027-01-10', TODAY)).toBe('runs out today')
    expect(whenText('2027-01-08', TODAY)).toBe('ran out on 2027-01-08')
  })
})

describe('the email', () => {
  const host = { name: 'Senchi Retreat', slug: 'senchi' }
  const base = 'https://senchi.example'

  it('names the partner, the check, the products and the stops after that day', () => {
    const m = reminderMessage(host, [{ stage: 'warn', check: check('2027-02-09') }], base, TODAY)
    expect(m.subject).toBe('Senchi: Dodi World: Public liability insurance runs out in 30 days (on 2027-02-09)')
    expect(m.text).toContain('- Dodi World: Public liability insurance runs out in 30 days (on 2027-02-09)')
    expect(m.text).toContain('Products that need it: Dodi Island cruise (on sale: it comes off sale when this runs out). 3 booked stops after that day.')
    expect(m.text).toContain('https://senchi.example/admin/senchi')
  })

  it('says so when no product needs it, and says one stop in the singular', () => {
    const m = reminderMessage(host, [{ stage: 'day', check: check('2027-01-10', { products: [], stopsAfter: 1 }) }], base, TODAY)
    expect(m.subject).toBe('Senchi: Dodi World: Public liability insurance runs out today')
    expect(m.text).toContain('No product needs it yet. 1 booked stop after that day.')
  })

  it('puts several in one email', () => {
    const m = reminderMessage(host, [
      { stage: 'warn', check: check('2027-02-09') },
      { stage: 'day', check: check('2027-01-10', { partnerId: 'p-boat', partnerName: 'Volta Boats', kind: 'boat_registration', label: 'Boat registration (Ghana Maritime Authority)', products: [{ id: 'b', name: 'Lake day-out', status: 'unpublished' }] }) }
    ], base, TODAY)
    expect(m.subject).toBe('Senchi: 2 partner checks run out today or soon at Senchi Retreat')
    expect(m.text).toContain('- Volta Boats: Boat registration (Ghana Maritime Authority) runs out today')
    expect(m.text).toContain('Products that need it: Lake day-out.')
  })

  it('says ran out when a catch-up is late', () => {
    const m = reminderMessage(host, [
      { stage: 'day', check: check('2027-01-08') },
      { stage: 'day', check: check('2027-01-09', { partnerId: 'p-boat', partnerName: 'Volta Boats', kind: 'boat_registration', label: 'Boat registration (Ghana Maritime Authority)' }) }
    ], base, TODAY)
    expect(m.subject).toBe('Senchi: 2 partner checks ran out or run out soon at Senchi Retreat')
  })
})

describe('System → Reminders sets how early and how late (#660, D274)', () => {
  const t = { checkWarnDays: 7, checkCatchUpDays: 1 }
  it('warns from the set days, and catches up only the set days late', () => {
    expect(remindersFor(check('2027-01-18'), TODAY, t).map(r => r.stage)).toEqual([]) // 8 days left
    expect(remindersFor(check('2027-01-17'), TODAY, t).map(r => r.stage)).toEqual(['warn']) // 7 days left
    expect(remindersFor(check('2027-01-09'), TODAY, t).map(r => r.stage)).toEqual(['day']) // a day late
    expect(remindersFor(check('2027-01-08'), TODAY, t).map(r => r.stage)).toEqual([]) // two days late
  })
})

describe('the email says the days System → Reminders sets (#660)', () => {
  it('names 30 days by default and the set days otherwise', () => {
    expect(reminderMessage({ name: 'Senchi Retreat', slug: 'senchi' }, [{ stage: 'warn', check: check('2027-01-17') }], 'https://x', TODAY).text).toContain('Each check is emailed twice: 30 days before it runs out, and on the day.')
    expect(reminderMessage({ name: 'Senchi Retreat', slug: 'senchi' }, [{ stage: 'warn', check: check('2027-01-17') }], 'https://x', TODAY, 7).text).toContain('Each check is emailed twice: 7 days before it runs out, and on the day.')
  })
})
