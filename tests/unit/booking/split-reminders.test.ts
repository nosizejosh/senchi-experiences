/**
 * Reminders to split payers (#102, D218): which round is due when, the
 * organiser's six-hour gap, and that a reminder names nobody else.
 */
import { describe, expect, it } from 'vitest'
import { REMINDER_RULES } from '../../../layers/booking/shared/utils/reminderRules'
import { byWhen, nextNudge, nudgeAllowed, reminderGot, roundDate, roundsForNow, splitReminderMessage, roundDue, type SplitReminderBooking, type SplitReminderPayer } from '../../../layers/booking/shared/utils/splitReminders'

const BRAND = { name: 'Show Up And Go', short: 'ShowUpGo', tagline: '' }

const NOW = new Date('2027-01-01T10:00:00Z')
const H = 3_600_000
const collecting = (hoursLeft: number): SplitReminderBooking => ({ status: 'awaiting_payment', split: 'equal', deadline: new Date(NOW.getTime() + hoursLeft * H), pays: 'full', balanceDueDate: null })
const kwame: SplitReminderPayer = { number: 2, isOrganiser: false, status: 'due', nowPesewas: 45_000 }
const ama: SplitReminderPayer = { number: 1, isOrganiser: true, status: 'due', nowPesewas: 45_000 }
const none = new Set<string>()

describe('roundDue', () => {
  it('sends start to a payer as soon as the bill is split, never to the organiser who split it', () => {
    expect(roundDue(collecting(24), kwame, none, null, NOW)).toBe('start')
    expect(roundDue(collecting(24), ama, none, null, NOW)).toBeNull()
  })
  it('sends last three hours before the deadline, an hour or more after start', () => {
    const started = new Date(NOW.getTime() - 2 * H)
    expect(roundDue(collecting(4), kwame, new Set(['start']), started, NOW)).toBeNull()
    expect(roundDue(collecting(3), kwame, new Set(['start']), started, NOW)).toBe('last')
    expect(roundDue(collecting(2), kwame, new Set(['start']), new Date(NOW.getTime() - 30 * 60_000), NOW)).toBeNull()
    expect(roundDue(collecting(2), kwame, new Set(['start', 'last']), started, NOW)).toBeNull()
    expect(roundDue(collecting(2), ama, none, null, NOW)).toBe('last')
  })
  it('reminds on a split quote as on a held booking (#534)', () => {
    expect(roundDue({ ...collecting(24), status: 'quoted' }, kwame, none, null, NOW)).toBe('start')
  })
  it('sends nothing to someone who has paid, was covered or dropped out, or after the deadline', () => {
    expect(roundDue(collecting(24), { ...kwame, nowPesewas: 0 }, none, null, NOW)).toBeNull()
    expect(roundDue(collecting(24), { ...kwame, status: 'covered' }, none, null, NOW)).toBeNull()
    expect(roundDue(collecting(24), { ...kwame, status: 'dropped' }, none, null, NOW)).toBeNull()
    expect(roundDue(collecting(0), kwame, none, null, NOW)).toBeNull()
    expect(roundDue({ ...collecting(24), split: null }, kwame, none, null, NOW)).toBeNull()
  })
  it('reminds of the rest a week and a day before the balance date of a split paid by deposit', () => {
    const b = (due: string): SplitReminderBooking => ({ status: 'confirmed', split: 'equal', deadline: null, pays: 'deposit', balanceDueDate: due })
    expect(roundDue(b('2027-01-09'), kwame, none, null, NOW)).toBeNull()
    expect(roundDue(b('2027-01-08'), kwame, none, null, NOW)).toBe('balance7:2027-01-08')
    expect(roundDue(b('2027-01-08'), kwame, new Set(['balance7:2027-01-08']), null, NOW)).toBeNull()
    expect(roundDue(b('2027-01-02'), kwame, none, null, NOW)).toBe('balance1:2027-01-02')
    expect(roundDue(b('2027-01-02'), kwame, new Set(['balance7:2027-01-02']), null, NOW)).toBe('balance1:2027-01-02')
    expect(roundDue(b('2027-01-01'), kwame, new Set(['balance1:2027-01-01']), null, NOW)).toBeNull()
    expect(roundDue(b('2026-12-31'), kwame, none, null, NOW)).toBeNull()
    expect(roundDue({ ...b('2027-01-02'), pays: 'full' }, kwame, none, null, NOW)).toBeNull()
  })
})

describe('a booking moved to another day (#1000)', () => {
  const row = (round: string, on: string) => ({ round, createdAt: new Date(`${on}T09:00:00Z`) })
  const left = (rows: Array<ReturnType<typeof row>>, due: string | null) => roundsForNow(rows, due).map(r => r.round)
  it('counts a balance reminder only for the date it was about', () => {
    expect(left([row('start', '2026-12-20'), row('balance7:2027-01-08', '2027-01-01')], '2027-01-08')).toEqual(['start', 'balance7:2027-01-08'])
    expect(left([row('start', '2026-12-20'), row('balance7:2027-01-08', '2027-01-01')], '2027-01-29')).toEqual(['start'])
    expect(left([row('balance1:2027-01-08', '2027-01-07'), row('nudge:1', '2027-01-07')], null)).toEqual(['nudge:1'])
  })
  it('tries a refused one from before again under its own name, so the channel that had it isn\'t sent it twice', () => {
    expect(roundsForNow([row('balance7', '2027-01-01'), row('start', '2026-12-20')], '2027-01-08').map(r => [r.round, r.kept])).toEqual([['balance7:2027-01-08', 'balance7'], ['start', 'start']])
  })
  it('takes one kept with no date as about a balance date as near as it was sent before, so nobody is reminded twice as this goes live', () => {
    expect(left([row('balance7', '2027-01-01')], '2027-01-08')).toEqual(['balance7:2027-01-08'])
    expect(left([row('balance1', '2027-01-07')], '2027-01-08')).toEqual(['balance1:2027-01-08'])
    expect(left([row('balance7', '2027-01-01')], '2027-01-09')).toEqual([])
    expect(left([row('balance7', '2027-01-01')], '2026-12-30')).toEqual([])
    // The last reminder for the 8th says nothing of the 13th: that date gets its own
    expect(left([row('balance1', '2027-01-07')], '2027-01-13')).toEqual([])
  })
  it('goes the days before that System → Reminders says', () => {
    const b: SplitReminderBooking = { status: 'confirmed', split: 'equal', deadline: null, pays: 'deposit', balanceDueDate: '2027-01-11' }
    const t = { ...REMINDER_RULES.defaults, splitBalanceFirstDays: 10, splitBalanceLastDays: 2 }
    expect(roundDue(b, kwame, none, null, NOW, t)).toBe('balance7:2027-01-11')
    expect(roundDue(b, kwame, none, null, NOW)).toBeNull()
    expect(roundDue({ ...b, balanceDueDate: '2027-01-03' }, kwame, none, null, NOW, t)).toBe('balance1:2027-01-03')
  })
  it('names the date of a round', () => {
    expect([roundDate('balance7:2027-01-08'), roundDate('balance7'), roundDate('start'), roundDate('nudge:3')]).toEqual(['2027-01-08', null, null, null])
  })
})

describe('an organiser\'s reminder', () => {
  it('goes at most once every six hours to one payer', () => {
    expect(nudgeAllowed(null, NOW)).toEqual({ ok: true })
    expect(nudgeAllowed(new Date(NOW.getTime() - 5 * H), NOW)).toEqual({ ok: false, at: new Date(NOW.getTime() + H) })
    expect(nudgeAllowed(new Date(NOW.getTime() - 6 * H), NOW)).toEqual({ ok: true })
  })
  it('numbers each reminder', () => {
    expect(nextNudge(['start', 'last'])).toBe(1)
    expect(nextNudge(['start', 'nudge:1', 'nudge:2'])).toBe(3)
  })
})

describe('splitReminderMessage', () => {
  const base = { brand: BRAND, firstName: 'Kwame', organiserName: 'Ama', code: 'SNCH-104', tripDate: '2027-01-09', amountPesewas: 45_000, deposit: false, deadline: new Date('2027-01-02T14:00:00Z'), balanceDueDate: '2027-01-02', link: 'https://senchi.example/g/abcdefghjkmn' }
  it('says the bill is split, the share, the deadline and the group page', () => {
    const m = splitReminderMessage({ ...base, round: 'start' })
    expect(m.sms).toBe('ShowUpGo: Kwame, the bill for the trip on Sat 9 Jan (SNCH-104) is split. Your share is GHS 450.00, to pay by 14:00 Sat 2 Jan. If a share is missing then, the places go and everyone who paid is refunded. Pay: https://senchi.example/g/abcdefghjkmn')
    expect(m.subject).toBe('Please pay your share for SNCH-104')
    expect(m.text).toContain('Pay on the group\'s page, by mobile money or card: https://senchi.example/g/abcdefghjkmn')
  })
  it('words the last call, a deposit, the balance and an organiser\'s reminder', () => {
    expect(splitReminderMessage({ ...base, round: 'last' }).sms).toContain('3 hours left: your share, GHS 450.00, for the trip on Sat 9 Jan (SNCH-104) is due by 14:00 Sat 2 Jan.')
    expect(splitReminderMessage({ ...base, round: 'start', deposit: true }).sms).toContain('Your deposit is GHS 450.00')
    expect(splitReminderMessage({ ...base, round: 'balance7:2027-01-02' }).sms).toContain('the rest of your share for the trip on Sat 9 Jan (SNCH-104), GHS 450.00, is due by 2 Jan 2027.')
    // Moved to a day so close that there is no balance date (#965): by the trip's day, never "by ."
    expect(splitReminderMessage({ ...base, round: 'nudge:1', balance: true, balanceDueDate: null }).sms).toContain('for the trip on Sat 9 Jan (SNCH-104) by 9 Jan 2027.')
    expect(splitReminderMessage({ ...base, round: 'nudge:1' }).sms).toContain('Ama asks you to pay your share, GHS 450.00, for the trip on Sat 9 Jan (SNCH-104) by 14:00 Sat 2 Jan.')
    // Once a deposit split is confirmed, an organiser's reminder is for the rest, by the balance date, never the past deadline
    expect(splitReminderMessage({ ...base, round: 'nudge:2', balance: true }).sms).toContain('Ama asks you to pay the rest of your share, GHS 450.00, for the trip on Sat 9 Jan (SNCH-104) by 2 Jan 2027.')
  })
  it('says a split quote ends rather than places going (#534)', () => {
    expect(splitReminderMessage({ ...base, round: 'last', quote: true }).sms).toContain('If a share is missing then, the quote ends and everyone who paid is refunded.')
  })
  it('stays in plain characters, within two text messages', () => {
    const m = splitReminderMessage({ ...base, round: 'start' })
    expect(m.sms).toMatch(/^[\x20-\x7E]+$/)
    expect(m.sms.length).toBeLessThanOrEqual(306)
  })
  it('writes Ghana time', () => {
    expect(byWhen(new Date('2027-01-02T09:05:00Z'))).toBe('09:05 Sat 2 Jan')
  })
})

describe('System → Reminders sets the split timings (#660, D274)', () => {
  const t = { splitLastHours: 6, splitLastAfterStartMinutes: 15, splitNudgeGapHours: 1 }
  it('the last reminder goes earlier, and sooner after the first', () => {
    const started = new Date(NOW.getTime() - 20 * 60_000)
    expect(roundDue(collecting(6), kwame, new Set(['start']), started, NOW)).toBeNull()
    expect(roundDue(collecting(6), kwame, new Set(['start']), started, NOW, t)).toBe('last')
    expect(roundDue(collecting(7), kwame, new Set(['start']), started, NOW, t)).toBeNull()
  })
  it('an organiser may remind again after the set gap', () => {
    expect(nudgeAllowed(new Date(NOW.getTime() - 61 * 60_000), NOW, t)).toEqual({ ok: true })
    expect(nudgeAllowed(new Date(NOW.getTime() - 61 * 60_000), NOW)).toMatchObject({ ok: false })
  })
  it('the last reminder says the hours it was sent with', () => {
    const m = splitReminderMessage({ round: 'last', brand: { name: 'Senchi', short: 'Senchi', tagline: '' }, firstName: 'Kwame', organiserName: 'Ama', code: 'SNCH-001', tripDate: '2027-01-15', amountPesewas: 50_000, deposit: false, deadline: new Date(NOW.getTime() + 6 * 3_600_000), balanceDueDate: null, link: 'https://x/g/abc', lastHours: 6 })
    expect(m.subject).toBe('6 hours left to pay your share for SNCH-001')
    expect(m.sms).toContain('6 hours left: your share')
    expect(splitReminderMessage({ round: 'last', brand: { name: 'Senchi', short: 'Senchi', tagline: '' }, firstName: null, organiserName: null, code: 'SNCH-001', tripDate: '2027-01-15', amountPesewas: 50_000, deposit: false, deadline: NOW, balanceDueDate: null, link: 'x', lastHours: 1 }).subject).toBe('1 hour left to pay your share for SNCH-001')
  })
})

describe('reminderGot: what an organiser is told became of a Remind (#928, D399)', () => {
  it.each([
    ['a text the provider took', { whatsapp: 'skipped', sms: 'sent' }, false, 'reached'],
    ['a text that may have gone', { sms: 'unclear' }, false, 'reached'],
    ['one the outbox held', { sms: 'held' }, false, 'reached'],
    ['a refused text beside an email that went', { sms: 'failed', email: 'sent' }, true, 'reached'],
    ['a WhatsApp message another tap is still sending', { whatsapp: 'sending' }, true, 'reached'],
    ['a text another tap is still sending', { whatsapp: 'skipped', sms: 'sending' }, true, 'reached'],
    ['a refused text and no other way', { whatsapp: 'skipped', sms: 'failed' }, true, 'refused'],
    ['Meta and the text provider both saying no', { whatsapp: 'failed', sms: 'failed' }, true, 'refused'],
    ['Meta saying to wait, for a number no text reaches', { whatsapp: 'failed', sms: 'not_configured' }, true, 'refused'],
    ['a refused email, with no way to text', { sms: 'not_configured', email: 'failed' }, true, 'refused'],
    ['a number not on WhatsApp that no text reaches', { whatsapp: 'failed', sms: 'not_configured' }, false, 'unreachable'],
    ['a number abroad with WhatsApp off', { whatsapp: 'skipped', sms: 'not_configured' }, false, 'unreachable'],
    ['nothing to go by', { email: 'no_address' }, false, 'unreachable']
  ] as const)('%s', (_, outcomes, again, got) => {
    expect(reminderGot(outcomes, again)).toBe(got)
  })
})
