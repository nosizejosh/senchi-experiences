import { describe, expect, it } from 'vitest'
import { PDF_LINE, csvCell, daysBetween, listWeek, mondayOf, statementMonth, owedFor, partnerKeeps, partnerUnitPesewas, statementCsv, statementLines, type Statement } from '../../../layers/booking/shared/utils/payouts'
import { pdfText, textPdf } from '../../../server/utils/simplePdf'

describe('what a partner is paid per unit (#46, D124)', () => {
  it('the net rate, or on commission the guest price less our share', () => {
    expect(partnerUnitPesewas({ rateBasis: 'net_rate', netRatePesewas: 35000, guestPricePesewas: 42000, commissionPercent: null })).toBe(35000)
    expect(partnerUnitPesewas({ rateBasis: 'commission', netRatePesewas: null, guestPricePesewas: 50000, commissionPercent: 15 })).toBe(42500)
    expect(partnerUnitPesewas({ rateBasis: 'commission', netRatePesewas: null, guestPricePesewas: 33300, commissionPercent: 12 })).toBe(29304)
    expect(partnerUnitPesewas({ rateBasis: 'net_rate', netRatePesewas: null, guestPricePesewas: 1, commissionPercent: null })).toBeNull()
  })
})

describe('what the partner keeps when a guest cancels (D9)', () => {
  it('nothing at 14 days or more, half at 7 to 13, all under 7', () => {
    expect([20, 14, 13, 7, 6, 0].map(d => partnerKeeps(null, d))).toEqual([0, 0, 50, 50, 100, 100])
  })
  it('a product\'s own Schedule A row, in any order', () => {
    const own = [{ minDaysBefore: 0, partnerKeepsPercent: 100 }, { minDaysBefore: 3, partnerKeepsPercent: 25 }]
    expect([5, 3, 2].map(d => partnerKeeps(own, d))).toEqual([25, 25, 100])
  })
  it('a delivered stop owes units × rate; a late cancellation its share, to the pesewa', () => {
    expect(owedFor('delivered', { units: 4, unitNetPesewas: 35000, onDate: '2027-03-06' })).toEqual({ amountPesewas: 140000, keepsPercent: 100 })
    expect(owedFor('late_cancel', { units: 3, unitNetPesewas: 33333, onDate: '2027-03-06', cancelledOn: '2027-02-25' })).toEqual({ amountPesewas: 50000, keepsPercent: 50 })
    expect(owedFor('late_cancel', { units: 2, unitNetPesewas: 35000, onDate: '2027-03-06', cancelledOn: '2027-02-01' })).toEqual({ amountPesewas: 0, keepsPercent: 0 })
    expect(owedFor('late_cancel', { units: 2, unitNetPesewas: 35000, onDate: '2027-03-06', cancelledOn: '2027-03-05' })).toEqual({ amountPesewas: 70000, keepsPercent: 100 })
    expect(owedFor('delivered', { units: 2, unitNetPesewas: null, onDate: '2027-03-06' })).toBeNull()
  })
})

describe('the Monday list', () => {
  it('belongs to this week\'s Monday and takes stops delivered up to yesterday (on Monday, last Sunday)', () => {
    expect(listWeek('2027-03-08')).toEqual({ weekOf: '2027-03-08', upTo: '2027-03-07' })
    expect(listWeek('2027-03-11')).toEqual({ weekOf: '2027-03-08', upTo: '2027-03-10' })
    expect(listWeek('2027-03-14')).toEqual({ weekOf: '2027-03-08', upTo: '2027-03-13' })
    expect(mondayOf('2027-01-03')).toBe('2026-12-28')
    expect(daysBetween('2027-02-25', '2027-03-06')).toBe(9)
  })
  it('a month is its first and last day; nonsense is null', () => {
    expect(statementMonth('2027-02')).toEqual({ from: '2027-02-01', to: '2027-02-28' })
    expect(statementMonth('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
    expect(statementMonth('2027-12')).toEqual({ from: '2027-12-01', to: '2027-12-31' })
    expect(statementMonth('2027-13')).toBeNull()
  })
})

describe('the statement', () => {
  const st: Statement = {
    host: 'Senchi Retreat',
    partner: 'Dodi World',
    from: '2027-03-01',
    to: '2027-03-31',
    rows: [
      { onDate: '2027-03-06', bookingCode: 'SNCH-AB12CD', label: 'Lake cruise', kind: 'delivered', units: 4, unitNetPesewas: 35000, keepsPercent: 100, amountPesewas: 140000, payout: 'PO-20270308-01', status: 'paid', paidOn: '2027-03-09', method: 'manual', reference: '58233671' },
      { onDate: '2027-03-13', bookingCode: 'SNCH-EF34GH', label: '=SUM(A1)', kind: 'late_cancel', units: 2, unitNetPesewas: 35000, keepsPercent: 50, amountPesewas: 35000, payout: 'PO-20270315-01', status: 'owed', paidOn: null, method: null, reference: null }
    ],
    totals: { owedPesewas: 175000, paidPesewas: 140000, stillOwedPesewas: 35000 }
  }
  it('CSV: one row a stop in cedis, how it was paid, a formula made inert, then the totals', () => {
    expect(statementCsv(st).split('\r\n')).toEqual([
      'date,booking,stop,what,units,unit_rate_ghs,partner_keeps_percent,amount_ghs,payout,status,paid_on,paid_by,reference',
      '2027-03-06,SNCH-AB12CD,Lake cruise,Delivered,4,350.00,100,1400.00,PO-20270308-01,paid,2027-03-09,mobile money,58233671',
      '2027-03-13,SNCH-EF34GH,\'=SUM(A1),Late cancellation,2,350.00,50,350.00,PO-20270315-01,owed,,,',
      'total owed,,,,,,,1750.00',
      'total paid,,,,,,,1400.00',
      'still owed,,,,,,,350.00',
      ''
    ])
    expect(csvCell('a, "b"')).toBe('"a, ""b"""')
  })
  it('PDF lines: a stop, then how it was paid; the amounts line up and every line fits the page', () => {
    const lines = statementLines({ ...st, rows: [...st.rows, { ...st.rows[0]!, label: 'A very long stop name that goes on and on', bookingCode: 'SNCH-ZZ99ZZ', method: 'paystack', reference: 'snch_po_po-20270308-01_1a2b3c4d' }] })
    expect(lines[0]).toBe('Partner: Dodi World')
    const i = lines.findIndex(l => l.startsWith('2027-03-06 SNCH-AB12CD'))
    expect(lines[i]).toMatch(/Lake cruise +4 +350\.00 +100% +1,400\.00$/)
    expect(lines.slice(i + 1, i + 3)).toEqual(['           PO-20270308-01: paid 2027-03-09 by mobile money', '           ref 58233671'])
    const j = lines.findIndex(l => l.includes('SNCH-EF34GH'))
    expect(lines[j]).toContain('(cancelled) =SUM(A1)')
    expect(lines[j]).toMatch(/50% +350\.00$/)
    expect(lines[j + 1]).toBe('           PO-20270315-01: not paid yet')
    const k = lines.findIndex(l => l.includes('SNCH-ZZ99ZZ'))
    expect(lines.slice(k + 1, k + 3)).toEqual(['           PO-20270308-01: paid 2027-03-09 by Paystack transfer', '           ref snch_po_po-20270308-01_1a2b3c4d'])
    // Amounts end in the same column; totals too
    const ends = lines.filter(l => /\d\.\d\d$/.test(l)).map(l => l.length)
    expect(new Set(ends).size).toBe(1)
    expect(lines.find(l => l.startsWith('Still owed'))).toMatch(/350\.00$/)
    // Courier 8.5 pt is 5.1 pt a letter: 98 letters fit between A4's 42 pt margins
    expect(PDF_LINE * 5.1).toBeLessThanOrEqual(595.28 - 2 * 42)
    expect(Math.max(...lines.map(l => l.length))).toBeLessThanOrEqual(PDF_LINE)
  })
})

describe('an affiliate\'s statement (#533, D228)', () => {
  const st: Statement = {
    host: 'Senchi Retreat',
    partner: 'Ama the creator',
    payee: 'affiliate',
    from: '2027-03-01',
    to: '2027-03-31',
    rows: [
      { onDate: '2027-03-06', bookingCode: 'SNCH-AB12CD', label: 'Booking by their link', kind: 'affiliate', units: 1, unitNetPesewas: 4000, keepsPercent: 100, amountPesewas: 4000, payout: 'PO-20270405-02', status: 'paid', paidOn: '2027-04-06', method: 'paystack', reference: 'snch_po_x' },
      { onDate: '2027-03-29', bookingCode: 'SNCH-EF34GH', label: 'Booking by their link', kind: 'affiliate', units: 1, unitNetPesewas: 2500, keepsPercent: 100, amountPesewas: 2500, payout: '', status: 'owed', paidOn: null, method: null, reference: null }
    ],
    totals: { owedPesewas: 6500, paidPesewas: 4000, stillOwedPesewas: 2500 }
  }
  it('names the affiliate, one share a booking, and how affiliates are paid; no partner wording', () => {
    const lines = statementLines(st)
    expect(lines[0]).toBe('Affiliate: Ama the creator')
    expect(lines.join('\n')).toContain('Earnings join a payout after their month ends')
    expect(lines.join('\n')).not.toMatch(/Late cancellation|Partner:/)
    expect(statementLines({ ...st, rows: [] }).join('\n')).toContain('No earnings this month.')
    expect(statementCsv(st).split('\r\n')[1]).toBe('2027-03-06,SNCH-AB12CD,Booking by their link,Affiliate share,1,40.00,100,40.00,PO-20270405-02,paid,2027-04-06,Paystack transfer,snch_po_x')
    expect(statementCsv(st).split('\r\n')[2]).toBe('2027-03-29,SNCH-EF34GH,Booking by their link,Affiliate share,1,25.00,100,25.00,,owed,,,')
  })
  it('a tip\'s reward is a line of its own, whole however long the place\'s name is, and the month adds up to what was paid (#1374)', () => {
    const tip = { onDate: '2027-03-08', bookingCode: '', label: 'Tip: The Very Long Name Of A Weaving House Beyond Adukrom Junction. Guests can book it', kind: 'tip', units: 1, unitNetPesewas: 5000, keepsPercent: 100, amountPesewas: 5000, payout: 'PO-20270405-02', status: 'paid', paidOn: '2027-04-06', method: 'manual', reference: 'MOMO12345' }
    const both = { ...st, rows: [...st.rows, tip], totals: { owedPesewas: 11_500, paidPesewas: 9000, stillOwedPesewas: 2500 } }
    expect(statementCsv(both).split('\r\n')[3]).toBe('2027-03-08,,Tip: The Very Long Name Of A Weaving House Beyond Adukrom Junction. Guests can book it,Tip reward,1,50.00,100,50.00,PO-20270405-02,paid,2027-04-06,mobile money,MOMO12345')
    const lines = statementLines(both)
    const at = lines.findIndex(l => l.startsWith('2027-03-08 '))
    expect(lines.slice(at, at + 4)).toEqual([
      '2027-03-08 Tip: The Very Long Name Of A Weaving Hous~      1      50.00   100%        50.00',
      '           e Beyond Adukrom Junction. Guests can book it',
      '           PO-20270405-02: paid 2027-04-06 by mobile money',
      '           ref MOMO12345'
    ])
    expect(lines.find(l => l.startsWith('2027-03-06 '))!.length).toBe(lines[at]!.length)
    expect(lines.every(l => l.length <= PDF_LINE)).toBe(true)
    expect(lines.join('\n')).toContain('dated the day it was given')
    // Nobody without one reads about tips
    expect(statementLines(st).join('\n')).not.toMatch(/told us of/)
  })
  it('a partner\'s statement is unchanged', () => {
    expect(statementLines({ ...st, payee: undefined, partner: 'Dodi World' })[0]).toBe('Partner: Dodi World')
  })
})

describe('the PDF', () => {
  it('is a valid PDF whose cross-reference points at each object', () => {
    const pdf = textPdf({ title: 'Payout statement, 2027-03', lines: Array.from({ length: 130 }, (_, i) => `Line ${i} (brackets) and \\ backslash`), footer: 'Dodi World' })
    const s = pdf.toString('latin1')
    expect(s.startsWith('%PDF-1.4')).toBe(true)
    expect(s.trimEnd().endsWith('%%EOF')).toBe(true)
    const start = Number(/startxref\n(\d+)/.exec(s)![1])
    expect(s.slice(start, start + 4)).toBe('xref')
    const offsets = [...s.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map(m => Number(m[1]))
    offsets.forEach((o, i) => expect(s.slice(o, o + String(i + 1).length + 6)).toBe(`${i + 1} 0 obj`))
    expect(s).toContain('/Count 3')
    expect(s).toContain('Line 129 \\(brackets\\) and \\\\ backslash')
    expect(s).toContain('Page 3 of 3')
  })
  it('keeps to the standard fonts\' characters', () => {
    expect(pdfText('GH₵1,400 · Kɔfi’s Café – Ɛ')).toBe('GHS 1,400 - Kofi\'s Cafe - E')
  })
})
