import { describe, expect, it } from 'vitest'
import { lateAlertMessage, lateAlerts, sortUntold } from '../../../layers/booking/shared/utils/lateAlerts'
import { todayLists, type TodayBooking } from '../../../layers/booking/shared/utils/staff'

/** Today's defaults (System → Bookings, #657) */
const RULES = { quoteLateHours: 24, balanceAheadDays: 7 }

const now = new Date('2026-12-15T10:00:00Z')
const b = (o: Partial<TodayBooking>): TodayBooking => ({
  id: 'x', code: 'SNCH-AAAAAA', status: 'requested', themeName: 'Team day out', onDate: '2027-01-20', guests: 12,
  contactName: 'Ama Owusu', totalPesewas: null, netPesewas: 0, balanceDueDate: null, holdExpiresAt: null, quoteValidUntil: null,
  createdAt: '2026-12-13T09:00:00Z', lines: [], ...o
} as TodayBooking)

describe('Today items that turn red are told once (#397, D129)', () => {
  const today = todayLists([
    b({ code: 'SNCH-REQOLD' }),
    b({ code: 'SNCH-REQNEW', createdAt: '2026-12-15T08:00:00Z' }),
    b({ code: 'SNCH-QUOTE1', status: 'quoted', totalPesewas: 600000, quoteValidUntil: '2026-12-15' }),
    b({ code: 'SNCH-BALDUE', status: 'balance_due', themeName: 'Romantic weekend', guests: 2, totalPesewas: 140800, netPesewas: 42240, balanceDueDate: '2026-12-14', onDate: '2026-12-21' }),
    b({ code: 'SNCH-PARTNR', status: 'awaiting_partner', themeName: 'Lake day-out', guests: 2, totalPesewas: 82200, netPesewas: 82200, lines: [{ label: 'Island cruise', asked: true, status: 'requested', partnerDueAt: '2026-12-15T09:30:00Z' }] })
  ], now, RULES)

  it('raises only the red items, each keyed by what went late and when; a partner\'s answer is left to the partner sweep\'s own email', () => {
    expect(today.partners.filter(i => i.late).map(i => i.code)).toEqual(['SNCH-PARTNR'])
    expect(lateAlerts(today)).toEqual([
      { kind: 'quote_request', key: 'quote_request:SNCH-REQOLD', code: 'SNCH-REQOLD', what: 'Team day out', due: '2026-12-13T09:00:00.000Z' },
      { kind: 'quote', key: 'quote:SNCH-QUOTE1:2026-12-15', code: 'SNCH-QUOTE1', what: 'Team day out · GH₵6,000.00', due: '2026-12-15' },
      { kind: 'balance', key: 'balance:SNCH-BALDUE:2026-12-14', code: 'SNCH-BALDUE', what: 'GH₵985.60 left', due: '2026-12-14' }
    ])
  })

  it('emails codes and what is late, never the guest', () => {
    const items = lateAlerts(today)
    const m = lateAlertMessage({ name: 'Senchi Retreat', slug: 'senchi' }, items, 'https://staging.example')
    expect(m.subject).toBe('Senchi: 3 items turned red on Today at Senchi Retreat')
    expect(m.text).toContain('- SNCH-BALDUE · A balance is overdue: GH₵985.60 left · due 2026-12-14\n  https://staging.example/admin/senchi/bookings/SNCH-BALDUE')
    expect(m.text).not.toContain('SNCH-PARTNR')
    expect(m.text).toContain('- SNCH-REQOLD · A quote request is waiting: Team day out · asked 2026-12-13 09:00 GMT')
    expect(m.text).toContain('Today: https://staging.example/admin/senchi')
    expect(m.text).not.toMatch(/Ama|Owusu|guests/)
    const one = lateAlertMessage({ name: 'Senchi Retreat', slug: 'senchi' }, items.slice(2), 'https://staging.example')
    expect(one.subject).toBe('Senchi: A balance is overdue (SNCH-BALDUE) at Senchi Retreat')
  })

  it('a balance given a new due date is a new alert; the same date is the same one', () => {
    const moved = todayLists([b({ code: 'SNCH-BALDUE', status: 'balance_due', themeName: 'Romantic weekend', guests: 2, totalPesewas: 140800, netPesewas: 42240, balanceDueDate: '2026-12-12', onDate: '2026-12-21' })], now, RULES)
    expect(lateAlerts(moved).map(a => a.key)).toEqual(['balance:SNCH-BALDUE:2026-12-12'])
    expect(lateAlerts(today).map(a => a.key)).toContain('balance:SNCH-BALDUE:2026-12-14')
  })

  it('sends untold alerts still red; the rest are marked not sent', () => {
    const untold = [{ id: '1', itemKey: 'quote:SNCH-QUOTE1:2026-12-15' }, { id: '2', itemKey: 'balance:SNCH-PAIDUP:2026-12-10' }]
    expect(sortUntold(untold, new Set(['quote:SNCH-QUOTE1:2026-12-15', 'quote_request:SNCH-OTHER']))).toEqual({ send: [untold[0]], stale: [untold[1]] })
    expect(sortUntold(untold, new Set())).toEqual({ send: [], stale: untold })
  })
})
