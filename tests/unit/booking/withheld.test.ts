import { describe, expect, it } from 'vitest'
import { remitBy, withheldCsv, withheldMonths, type WithheldCell } from '../../../layers/booking/shared/utils/withheld'

const cell = (over: Partial<WithheldCell>): WithheldCell => ({ month: '2027-03', payeeKind: 'partner', payeeId: 'p1', payee: 'Dodi World', payments: 1, duePesewas: 300000, withheldPesewas: 22500, ratesBp: [750], ...over })

describe('withheld for GRA (#555, D216)', () => {
  it('is due by the 15th of the next month, December into January', () => {
    expect(remitBy('2027-03')).toBe('2027-04-15')
    expect(remitBy('2027-12')).toBe('2028-01-15')
  })
  it('lists every month newest first, each payee with something withheld by name, and the month\'s totals', () => {
    const rows = withheldMonths(['2027-02', '2027-03'], [cell({}), cell({ payeeKind: 'affiliate', payeeId: 'a1', payee: 'Ama Owusu', duePesewas: 40000, withheldPesewas: 3000 }), cell({ payeeId: 'p2', payee: 'Akwamu Guides', withheldPesewas: 0 })])
    expect(rows.map(r => r.month)).toEqual(['2027-03', '2027-02'])
    expect(rows[0]!.payees.map(p => p.payee)).toEqual(['Ama Owusu', 'Dodi World'])
    expect([rows[0]!.duePesewas, rows[0]!.withheldPesewas]).toEqual([340000, 25500])
    expect(rows[1]).toEqual({ month: '2027-02', remitBy: '2027-03-15', duePesewas: 0, withheldPesewas: 0, payees: [] })
  })
  it('writes a CSV of payees and amounts, oldest month first, with no guest or booking', () => {
    const csv = withheldCsv(withheldMonths(['2027-03'], [cell({ ratesBp: [500, 750] }), cell({ payeeKind: 'affiliate', payeeId: 'a1', payee: '=Ama', duePesewas: 40000, withheldPesewas: 3000 })]))
    expect(csv.split('\r\n')).toEqual([
      'month,remit_by,payee,payee_kind,payments,due_ghs,rate,withheld_ghs',
      "2027-03,2027-04-15,'=Ama,affiliate,1,400.00,7.5%,30.00",
      '2027-03,2027-04-15,Dodi World,partner,1,3000.00,5% 7.5%,225.00',
      '2027-03,2027-04-15,total,,2,3400.00,,255.00',
      ''
    ])
  })
})
