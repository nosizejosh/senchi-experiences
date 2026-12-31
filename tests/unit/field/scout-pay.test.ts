import { describe, expect, it } from 'vitest'
import { clawBackUntil, firstBookingEarns, joinPayout, monthsEarned, nextMonth, payLineWords, payOn, payOnThroughout } from '../../../layers/field/shared/utils/scoutPay'
import { SCOUT_PAY_RULES, type ScoutPayRules } from '../../../layers/field/shared/utils/scoutPayRules'
import { PDF_LINE, statementCsv, statementLines, type Statement } from '../../../layers/booking/shared/utils/payouts'
import { checkRules, type RuleEra } from '../../../layers/shared/shared/utils/ruleSettings'

/** Pay went on at noon on 9 January 2027 */
const ON = new Date('2027-01-09T12:00:00Z')
const on = (over: Partial<ScoutPayRules> = {}): ScoutPayRules => ({ ...SCOUT_PAY_RULES.defaults, pay: 'on', ...over })
const eras = (...later: Array<[string, Partial<ScoutPayRules>]>): RuleEra<ScoutPayRules>[] => {
  const all = [{ from: null as Date | null, rules: SCOUT_PAY_RULES.defaults }, { from: ON, rules: on() }, ...later.map(([at, r]) => ({ from: new Date(at), rules: on(r) }))]
  return all.map((e, i) => ({ ...e, to: all[i + 1]?.from ?? null }))
}
const days = (month: string, from: number, n: number) => Array.from({ length: n }, (_, i) => `${month}-${String(from + i).padStart(2, '0')}`)

describe('the settings (#1107, D267)', () => {
  it('are the Senchi Scouts doc\'s, and off', () => {
    expect(SCOUT_PAY_RULES.defaults).toEqual({ pay: 'off', basePesewas: 40_000, fieldDays: 12, transportPesewas: 15_000, partnerPesewas: 8_000, bookingPesewas: 10_000, bookingDays: 90, clawBackDays: 60 })
  })
  it('hold a value to its bounds', () => {
    for (const bad of [{ basePesewas: 500_100 }, { basePesewas: -100 }, { partnerPesewas: 8_050 }, { fieldDays: 0 }, { clawBackDays: 366 }]) expect(checkRules(SCOUT_PAY_RULES, on(bad))).toHaveProperty('error')
  })
})

describe('a month\'s base, and the transport and data with it', () => {
  it('is earned by 12 days in the field, and not by 11', () => {
    expect(monthsEarned(days('2027-02', 1, 11), eras(), '2027-03-01')).toEqual([])
    expect(monthsEarned(days('2027-02', 1, 12), eras(), '2027-03-01')).toEqual([
      { kind: 'base', amountPesewas: 40_000, onDate: '2027-02-28', fieldDays: 12 }, { kind: 'transport', amountPesewas: 15_000, onDate: '2027-02-28', fieldDays: 12 }])
  })
  it('counts a day once, however many visits it had', () => {
    expect(monthsEarned([...days('2027-02', 1, 11), '2027-02-11', '2027-02-11'], eras(), '2027-03-01')).toEqual([])
  })
  it('waits for the month to end', () => {
    expect(monthsEarned(days('2027-02', 1, 20), eras(), '2027-02-28')).toEqual([])
  })
  it('counts only days while pay was on: the 8 before were paid by hand', () => {
    expect(monthsEarned(days('2027-01', 1, 19), eras(), '2027-02-01')).toEqual([])
    expect(monthsEarned(days('2027-01', 1, 20), eras(), '2027-02-01').map(l => l.fieldDays)).toEqual([12, 12])
  })
  it('is at what was set as the month ended, and a change never reaches a month before it', () => {
    const e = eras(['2027-02-20T09:00:00Z', { basePesewas: 50_000 }], ['2027-03-05T09:00:00Z', { basePesewas: 60_000 }])
    expect(monthsEarned([...days('2027-01', 9, 12), ...days('2027-02', 1, 12)], e, '2027-04-01').filter(l => l.kind === 'base').map(l => l.amountPesewas)).toEqual([40_000, 50_000])
  })
  it('is nothing for a month that ended with pay off', () => {
    expect(monthsEarned(days('2027-02', 1, 14), eras(['2027-02-20T09:00:00Z', { pay: 'off' }]), '2027-03-01')).toEqual([])
  })
  it('leaves out a line set to nothing', () => {
    expect(monthsEarned(days('2027-02', 1, 12), eras(['2027-01-10T00:00:00Z', { transportPesewas: 0 }]), '2027-03-01').map(l => l.kind)).toEqual(['base'])
  })
})

describe('when pay went on', () => {
  it('a fee earned that morning was paid by hand; one that afternoon counts', () => {
    expect(payOn(eras(), new Date('2027-01-09T11:59:00Z'))).toBeNull()
    expect(payOn(eras(), new Date('2027-01-09T12:00:00Z'))?.partnerPesewas).toBe(8_000)
  })
})

describe('switched off, and on again', () => {
  const e = eras(['2027-02-10T12:00:00Z', { pay: 'off' }], ['2027-02-20T12:00:00Z', {}])
  it('owes what was earned while it was on, and never what wasn\'t', () => {
    expect(payOn(e, new Date('2027-02-10T11:00:00Z'))?.partnerPesewas).toBe(8_000)
    expect(payOn(e, new Date('2027-02-15T11:00:00Z'))).toBeNull()
    expect(monthsEarned(days('2027-02', 1, 21), e, '2027-03-01')).toEqual([])
    expect(monthsEarned(days('2027-02', 1, 22), e, '2027-03-01').map(l => l.fieldDays)).toEqual([12, 12])
  })
  it('R22 has no number for a month it wasn\'t on all through', () => {
    const month = (m: string) => ({ from: `${m}-01`, to: new Date(Date.parse(`${nextMonth(`${m}-01`)}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10) })
    expect(['2026-12', '2027-01', '2027-02', '2027-03'].map(m => payOnThroughout(e, month(m)))).toEqual([false, false, false, true])
    expect(payOnThroughout(eras(['2027-02-10T12:00:00Z', { basePesewas: 50_000 }]), month('2027-02'))).toBe(true)
  })
})

describe('a partner\'s first completed booking', () => {
  const b = { doneOn: '2027-04-10', feeOn: '2027-01-20', liveOn: '2027-02-28' }
  it('earns the bonus inside the days from the first day on sale, the last one with them', () => {
    expect(firstBookingEarns(b, eras())).toBe(10_000)
    expect(firstBookingEarns({ ...b, doneOn: '2027-05-29' }, eras())).toBe(10_000)
    expect(firstBookingEarns({ ...b, doneOn: '2027-05-30' }, eras())).toBe(0)
  })
  it('earns it whenever it comes when the days are 0', () => {
    expect(firstBookingEarns({ ...b, doneOn: '2027-12-01' }, eras(['2027-01-10T00:00:00Z', { bookingDays: 0 }]))).toBe(10_000)
  })
  it('earns nothing for a partner who sold with us before the scout brought them', () => {
    expect(firstBookingEarns({ ...b, doneOn: '2027-01-19' }, eras())).toBe(0)
  })
})

describe('what joins a payout', () => {
  const l = (amountPesewas: number) => ({ amountPesewas })
  it('takes a claw-back off with what was earned', () => {
    expect(joinPayout([l(8_000), l(-8_000), l(8_000)]).reduce((n, x) => n + x.amountPesewas, 0)).toBe(8_000)
  })
  it('pays nothing while they owe more than they earned: both wait, however small the fee is now', () => {
    expect(joinPayout([l(-8_000), l(5_000)])).toEqual([])
    expect(joinPayout([l(-8_000), l(-8_000), l(10_000)])).toEqual([])
    const all = [l(-8_000), l(5_000), l(5_000)]
    expect(joinPayout(all)).toEqual(all)
  })
  it('takes off an open payout what it covers, and what was earned waits with the rest', () => {
    expect(joinPayout([l(-8_000), l(-8_000), l(5_000)], 9_000)).toEqual([l(-8_000)])
    expect(joinPayout([l(-8_000), l(5_000)], 3_000)).toHaveLength(2)
  })
  it('makes no payout out of claw-backs alone, and takes them off one still open', () => {
    expect(joinPayout([l(-8_000)])).toEqual([])
    expect(joinPayout([l(-8_000)], 8_000)).toEqual([l(-8_000)])
    expect(joinPayout([l(-8_000)], 7_900)).toEqual([])
  })
})

describe('taking a fee back', () => {
  it('is open for the days set, the last one with them', () => {
    expect(clawBackUntil('2027-01-20', 60)).toBe('2027-03-21')
  })
})

describe('each line names what earned it', () => {
  const l = { onDate: '2027-01-31', fieldDays: null, who: 'Kofi\'s Boats', why: null }
  it('in words', () => {
    expect(payLineWords({ ...l, kind: 'base', fieldDays: 14 })).toBe('Base for January 2027: 14 days in the field')
    expect(payLineWords({ ...l, kind: 'transport', fieldDays: 1 })).toBe('Transport and data for January 2027: 1 day in the field')
    expect(payLineWords({ ...l, kind: 'partner' })).toBe('Verified partner: Kofi\'s Boats')
    expect(payLineWords({ ...l, kind: 'first_booking' })).toBe('First booking completed: Kofi\'s Boats')
    expect(payLineWords({ ...l, kind: 'claw_back', why: 'never_agreed' })).toBe('Fee taken back: Kofi\'s Boats. They say they never agreed')
    expect(payLineWords({ ...l, kind: 'partner', who: null })).toBe('Verified partner: a business since cleared')
  })
  it('on the statement, whole however long the name, inside the page\'s width, with the tax held back', () => {
    const label = payLineWords({ ...l, kind: 'claw_back', who: 'The Very Long Name Of A Boat And Fishing Business At Atimpoku Bridge', why: 'false_details' })
    const row = { bookingCode: '', kind: 'partner', units: 1, keepsPercent: 100, payout: 'PO-20270201-01', status: 'paid', paidOn: '2027-02-02', method: 'manual', reference: 'MP270202.1' }
    const st: Statement = { host: '82Brands', partner: 'Ama', payee: 'scout', from: '2027-01-01', to: '2027-01-31',
      rows: [{ ...row, onDate: '2027-01-20', label: 'Verified partner: Kofi\'s Boats', unitNetPesewas: 8_000, amountPesewas: 8_000 }, { ...row, onDate: '2027-01-25', label, unitNetPesewas: -8_000, amountPesewas: -8_000 }],
      totals: { owedPesewas: 0, paidPesewas: 0, stillOwedPesewas: 0 }, payouts: [{ code: 'PO-20270201-01', duePesewas: 40_000, whtRateBp: 750, withheldPesewas: 3_000, sentPesewas: 37_000, status: 'paid' }] }
    const lines = statementLines(st)
    expect(lines[0]).toBe('Scout: Ama')
    expect(Math.max(...lines.map(x => x.length))).toBeLessThanOrEqual(PDF_LINE)
    expect(lines.join('').replace(/\s+/g, ' ')).toContain('proved false')
    expect(lines.find(x => x.includes('withholding tax 7.5%'))).toMatch(/-30\.00$/)
    expect(statementCsv(st)).toContain('-80.00')
  })
})
