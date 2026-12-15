/**
 * The back office's Today and booking helpers (#45, D104). Expected values
 * are written out, not recomputed with the code under test.
 */
import { describe, expect, it } from 'vitest'
import { defaultValidUntil, guestWhatsApp, quotePrefill, safeDetails, staffCedis, staffSpan, todayLists, type TodayBooking } from '../../../layers/booking/shared/utils/staff'

const NOW = new Date('2027-03-10T09:00:00Z')
const base: TodayBooking = {
  code: 'SNCH-AAAAAA', status: 'confirmed', themeName: 'lake-day-out', onDate: '2027-03-20', guests: 2, contactName: 'Ama Mensah',
  totalPesewas: 100_000, netPesewas: 30_000, balanceDueDate: '2027-03-13', holdExpiresAt: null, quoteValidUntil: null,
  createdAt: '2027-03-01T10:00:00Z', lines: []
}
const make = (o: Partial<TodayBooking>): TodayBooking => ({ ...base, ...o })

describe('Today (#45)', () => {
  it('a stop waiting on its partner shows the time left, and goes red once over', () => {
    const t = todayLists([
      make({ code: 'SNCH-PPPPP1', status: 'awaiting_partner', lines: [{ label: 'Dodi Island cruise', asked: true, status: 'requested', partnerDueAt: '2027-03-10T12:20:00Z' }, { label: 'Lunch', asked: false, status: 'accepted', partnerDueAt: null }] }),
      make({ code: 'SNCH-PPPPP2', status: 'awaiting_partner', lines: [{ label: 'Boat', asked: true, status: 'requested', partnerDueAt: '2027-03-10T08:30:00Z' }] })
    ], NOW)
    expect(t.partners.map(i => [i.code, i.title, i.late])).toEqual([['SNCH-PPPPP2', 'Boat', true], ['SNCH-PPPPP1', 'Dodi Island cruise', false]])
    expect(t.partners[1]!.detail).toBe('Ama Mensah · 2 guests · 2027-03-20 · 3 h 20 min left')
    expect(t.partners[0]!.detail).toBe('Ama Mensah · 2 guests · 2027-03-20 · 30 min over: refunded in full when the sweep runs')
  })

  it('a quote request is late after 24 hours', () => {
    const t = todayLists([
      make({ code: 'SNCH-RRRRR1', status: 'requested', totalPesewas: null, createdAt: '2027-03-09T10:00:00Z' }),
      make({ code: 'SNCH-RRRRR2', status: 'requested', totalPesewas: null, createdAt: '2027-03-09T08:00:00Z' }),
      make({ code: 'SNCH-RRRRR3', status: 'requested', totalPesewas: null, createdAt: '2027-03-10T08:59:40Z' })
    ], NOW)
    expect(t.quoteRequests.map(i => [i.code, i.late, i.detail.split(' · ').pop()])).toEqual([['SNCH-RRRRR2', true, 'asked 25 h ago'], ['SNCH-RRRRR1', false, 'asked 23 h ago'], ['SNCH-RRRRR3', false, 'asked just now']])
  })

  it('a quote out shows its last day, red on that day', () => {
    const t = todayLists([
      make({ code: 'SNCH-QQQQQ1', status: 'quoted', quoteValidUntil: '2027-03-10', totalPesewas: 1_350_000 }),
      make({ code: 'SNCH-QQQQQ2', status: 'quoted', quoteValidUntil: '2027-03-15', totalPesewas: 500_000 })
    ], NOW)
    expect(t.quotesOut.map(i => [i.code, i.title, i.late])).toEqual([['SNCH-QQQQQ1', 'lake-day-out · GH₵13,500.00', true], ['SNCH-QQQQQ2', 'lake-day-out · GH₵5,000.00', false]])
    expect(t.quotesOut[0]!.detail).toMatch(/last day to pay is today$/)
  })

  it('balances due within a week, the money left, red once past', () => {
    const t = todayLists([
      make({ code: 'SNCH-BBBBB1' }),
      make({ code: 'SNCH-BBBBB2', status: 'balance_due', balanceDueDate: '2027-03-09' }),
      make({ code: 'SNCH-BBBBB3', balanceDueDate: '2027-03-18' }),
      make({ code: 'SNCH-BBBBB4', netPesewas: 100_000 })
    ], NOW)
    expect(t.balances.map(i => [i.code, i.title, i.late])).toEqual([['SNCH-BBBBB2', 'GH₵700.00 left', true], ['SNCH-BBBBB1', 'GH₵700.00 left', false]])
  })

  it('holds about to lapse, and today\'s and tomorrow\'s trips', () => {
    const t = todayLists([
      make({ code: 'SNCH-HHHHH1', status: 'awaiting_payment', holdExpiresAt: '2027-03-10T09:12:00Z' }),
      make({ code: 'SNCH-HHHHH2', status: 'awaiting_payment', holdExpiresAt: '2027-03-10T08:59:00Z' }),
      make({ code: 'SNCH-TTTTT1', status: 'paid', onDate: '2027-03-11', lines: [{ label: 'Cruise', asked: false, status: 'accepted', partnerDueAt: null }, { label: 'Boat', asked: false, status: 'cancelled', partnerDueAt: null }] }),
      make({ code: 'SNCH-TTTTT2', status: 'paid', onDate: '2027-03-10', balanceDueDate: null }),
      make({ code: 'SNCH-TTTTT3', status: 'cancelled', onDate: '2027-03-10' })
    ], NOW)
    expect(t.holds.map(i => [i.code, i.detail.split(' · ').pop()])).toEqual([['SNCH-HHHHH1', 'places let go in 12 min']])
    expect(t.trips.map(i => [i.code, i.title])).toEqual([['SNCH-TTTTT2', 'Today · lake-day-out'], ['SNCH-TTTTT1', 'Tomorrow · lake-day-out']])
    expect(t.trips[1]!.detail).toBe('Ama Mensah · 2 guests · 2027-03-11 · Cruise')
  })

  it('counts what is late across the lists', () => {
    const t = todayLists([
      make({ code: 'SNCH-LLLLL1', status: 'requested', createdAt: '2027-03-01T00:00:00Z' }),
      make({ code: 'SNCH-LLLLL2', status: 'balance_due', balanceDueDate: '2027-03-01' })
    ], NOW)
    expect(t.late).toBe(2)
  })
})

describe('booking helpers (#45)', () => {
  it('a WhatsApp link from a Ghana number, with the message', () => {
    expect(guestWhatsApp('+233241234567', 'Hi Ama')).toBe('https://wa.me/233241234567?text=Hi%20Ama')
    expect(guestWhatsApp('024 123 4567', 'Hi')).toBe('https://wa.me/233241234567?text=Hi')
    expect(guestWhatsApp(null, 'Hi')).toBeNull()
    expect(guestWhatsApp('12', 'Hi')).toBeNull()
  })

  it('the quote builder starts from the last quote, else the catalogue price for the units', () => {
    expect(quotePrefill([
      { product: 'cruise', label: 'Cruise', units: 25, unitPricePesewas: 12_000, amountPesewas: null },
      { product: 'bus', label: 'Bus', units: 1, unitPricePesewas: null, amountPesewas: 300_000 },
      { product: 'lunch', label: 'Lunch', units: null, unitPricePesewas: null, amountPesewas: null }
    ])).toEqual({ cruise: 300_000, bus: 300_000, lunch: null })
  })

  it('a quote\'s last day is a week away, never after the trip', () => {
    expect(defaultValidUntil('2027-04-01', '2027-03-10')).toBe('2027-03-17')
    expect(defaultValidUntil('2027-03-12', '2027-03-10')).toBe('2027-03-12')
    expect(defaultValidUntil('2027-03-08', '2027-03-10')).toBe('2027-03-10')
  })

  it('history details never carry a contact', () => {
    expect(safeDetails('{"from":"requested","totalPesewas":5,"contactPhone":"+233","email":"a@b","guestName":"x"}')).toEqual({ from: 'requested', totalPesewas: 5 })
    expect(safeDetails('not json')).toBeNull()
    expect(safeDetails(null)).toBeNull()
  })

  it('money and time words', () => {
    expect(staffCedis(123_456)).toBe('GH₵1,234.56')
    expect(staffCedis(null)).toBe('—')
    expect([staffSpan(45), staffSpan(200), staffSpan(120), staffSpan(-30), staffSpan(4320)]).toEqual(['45 min', '3 h 20 min', '2 h', '30 min', '3 days'])
  })
})
