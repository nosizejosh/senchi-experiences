/** Cancelling a booking on credit (#632, D287): what is charged, what goes back and how, and the invoice for it */
import { describe, expect, it } from 'vitest'
import { byHandEnded, byHandMoney, byHandRoom, chargeDueOn, creditCancelMoney, owedInAll, paybackRefusal, transferRefusal, transfersToPayBack } from '../../../layers/booking/shared/utils/credit'
import { chargeInvoice } from '../../../layers/booking/shared/utils/corporate'
import { planCancel } from '../../../layers/booking/shared/utils/cancel'
import { guestPayAmount, nextUp } from '../../../layers/booking/shared/utils/guestBooking'
import { receiptMessage, receiptSms } from '../../../layers/booking/shared/utils/receipt'
import { statusAfterRefund } from '../../../layers/booking/shared/utils/settle'

const BRAND = { name: 'Show Up And Go', short: 'ShowUpGo', tagline: '' }

const money = (termsKeepPesewas: number, paystackPesewas: number, transfersPesewas: number) => creditCancelMoney({ termsKeepPesewas, paystackPesewas, transfersPesewas })

describe('the money of a cancellation on credit', () => {
  it('nothing in: the whole charge is left', () => {
    expect(money(792_000, 0, 0)).toEqual({ chargePesewas: 792_000, refundPesewas: 0, backPesewas: 0, leftPesewas: 792_000 })
  })
  it('some in: it goes towards the charge', () => {
    expect(money(792_000, 100_000, 200_000)).toEqual({ chargePesewas: 792_000, refundPesewas: 0, backPesewas: 0, leftPesewas: 492_000 })
  })
  it('more than the charge: Paystack goes back first, transfers only above the whole charge', () => {
    expect(money(792_000, 584_000, 1_000_000)).toEqual({ chargePesewas: 792_000, refundPesewas: 584_000, backPesewas: 208_000, leftPesewas: 0 })
    expect(money(792_000, 1_000_000, 500_000)).toEqual({ chargePesewas: 792_000, refundPesewas: 708_000, backPesewas: 0, leftPesewas: 0 })
  })
  it('nothing kept: everything goes back', () => {
    expect(money(0, 300_000, 500_000)).toEqual({ chargePesewas: 0, refundPesewas: 300_000, backPesewas: 500_000, leftPesewas: 0 })
  })
  it('never loses or makes a pesewa', () => {
    for (const keep of [0, 1, 333, 792_001]) for (const card of [0, 1, 400_000, 1_584_000]) for (const bank of [0, 7, 792_001, 1_584_000]) {
      const m = money(keep, card, bank)
      expect(card + bank - m.refundPesewas - m.backPesewas + m.leftPesewas).toBe(keep)
      expect(m.refundPesewas).toBeLessThanOrEqual(card)
      expect(m.backPesewas).toBeLessThanOrEqual(bank)
      expect(m.leftPesewas === 0 || (m.refundPesewas === 0 && m.backPesewas === 0)).toBe(true)
    }
  })
  it('by hand: Finance is told what is over after Paystack\'s own refund, not only the transfers above the charge', () => {
    expect(byHandMoney({ termsKeepPesewas: 792_000, paystackPesewas: 584_000, transfersPesewas: 1_000_000, refundPesewas: 0 })).toMatchObject({ backPesewas: 792_000, leftPesewas: 0 })
    expect(byHandMoney({ termsKeepPesewas: 792_000, paystackPesewas: 0, transfersPesewas: 200_000, refundPesewas: 0 })).toMatchObject({ backPesewas: 0, leftPesewas: 592_000 })
    expect(byHandMoney({ termsKeepPesewas: 0, paystackPesewas: 200_000, transfersPesewas: 500_000, refundPesewas: 200_000 })).toMatchObject({ backPesewas: 500_000, leftPesewas: 0 })
  })
  it('what is still to be paid back by bank: what is above the charge, up to the transfers', () => {
    expect(transfersToPayBack({ chargePesewas: 792_000, paystackPesewas: 0, transfersPesewas: 1_000_000 })).toBe(208_000)
    expect(transfersToPayBack({ chargePesewas: 792_000, paystackPesewas: 792_000, transfersPesewas: 1_000_000 })).toBe(1_000_000) // the charge was paid by card, then the transfer was seen
    expect(transfersToPayBack({ chargePesewas: null, paystackPesewas: 0, transfersPesewas: 1_000_000 })).toBe(0)
  })
  it('the charge is what the terms keep, though nothing was paid', () => {
    const plan = planCancel({ why: 'guest', status: 'confirmed', tripDate: '2027-03-20', today: '2027-03-10', policy: [{ minDaysBefore: 14, refundPercent: 100 }, { minDaysBefore: 7, refundPercent: 50 }], lines: [{ amountPesewas: 1_584_000, status: 'accepted', refundTiers: null }], payments: [], totalPesewas: 1_584_000 })
    expect(plan).toMatchObject({ termsKeepPesewas: 792_000, keptPesewas: 0, refundPesewas: 0 })
    expect(planCancel({ why: 'full_refund', status: 'confirmed', tripDate: '2027-03-20', today: '2027-03-10', policy: null, lines: [{ amountPesewas: 1_584_000, status: 'accepted', refundTiers: null }], payments: [], totalPesewas: 1_584_000 }).termsKeepPesewas).toBe(0)
  })
})

describe('when it is due, and what may be recorded', () => {
  it('the booking\'s own net days after the day it was cancelled', () => {
    expect(chargeDueOn({ onDate: '2027-03-20', nights: 2, creditDueOn: '2027-04-21' }, '2027-03-10')).toBe('2027-04-09')
    expect(chargeDueOn({ onDate: '2027-03-20', nights: null, creditDueOn: '2027-04-03' }, '2027-03-19')).toBe('2027-04-02')
  })
  it('a cancelled booking owes its charge and nothing else', () => {
    expect(owedInAll({ status: 'cancelled', totalPesewas: 1_584_000, cancelChargePesewas: 792_000 })).toBe(792_000)
    expect(owedInAll({ status: 'cancelled', totalPesewas: 1_584_000, cancelChargePesewas: null })).toBe(0)
    expect(owedInAll({ status: 'confirmed', totalPesewas: 1_584_000, cancelChargePesewas: null })).toBe(1_584_000)
  })
  it('a transfer up to what the trip had left, even above the charge; none on one settled by hand', () => {
    const t = { amountPesewas: 100_000, receivedOn: '2027-03-12', reference: 'GCB FT1' }
    const b = { onCredit: true, status: 'cancelled', leftPesewas: 792_000, roomPesewas: 1_584_000 }
    expect(transferRefusal(t, { ...b, chargePesewas: 792_000 }, '2027-03-12')).toBeNull()
    expect(transferRefusal(t, { ...b, chargePesewas: null }, '2027-03-12')).toMatch(/nothing more is due/)
    expect(transferRefusal(t, { ...b, chargePesewas: 0 }, '2027-03-12')).toBeNull()
    expect(transferRefusal({ ...t, amountPesewas: 1_584_000 }, { ...b, chargePesewas: 792_000 }, '2027-03-12')).toBeNull()
    expect(transferRefusal({ ...t, amountPesewas: 1_584_001 }, { ...b, chargePesewas: 792_000 }, '2027-03-12')).toBe('That is more than the trip had left to pay (GH₵15,840.00).')
  })
  it('a payback up to what is owed back, once sent, with the bank\'s reference', () => {
    const t = { amountPesewas: 208_000, sentOn: '2027-03-12', reference: 'GCB OUT 1' }
    const b = { settled: true, backPesewas: 208_000 }
    expect(paybackRefusal(t, b, '2027-03-12')).toBeNull()
    expect(paybackRefusal({ ...t, amountPesewas: 208_001 }, b, '2027-03-12')).toBe('That is more than is to be paid back (GH₵2,080.00).')
    expect(paybackRefusal(t, { ...b, backPesewas: 0 }, '2027-03-12')).toMatch(/no bank transfer to pay back/)
    expect(paybackRefusal(t, { ...b, settled: false }, '2027-03-12')).toMatch(/no bank transfer to pay back/)
    expect(paybackRefusal({ ...t, sentOn: '2027-03-13' }, b, '2027-03-12')).toMatch(/future/)
    expect(paybackRefusal({ ...t, reference: 'x' }, b, '2027-03-12')).toMatch(/reference/)
  })
  it('settled by hand: what Finance did by bank, within what the trip cost and what came by bank (#801, D369)', () => {
    const ended = (o: object) => byHandEnded({ onCredit: true, status: 'cancelled', chargePesewas: null, ...o })
    expect([ended({}), ended({ status: 'refunded' }), ended({ chargePesewas: 0 }), ended({ status: 'confirmed' }), ended({ onCredit: false })]).toEqual([true, true, false, false, false])
    expect(byHandRoom({ totalPesewas: 1_584_000, paystackPesewas: 0, transfersPesewas: 1_000_000 })).toEqual({ inPesewas: 584_000, backPesewas: 1_000_000 })
    expect(byHandRoom({ totalPesewas: 1_584_000, paystackPesewas: 584_000, transfersPesewas: 1_100_000 }).inPesewas).toBe(0)
    const day = '2027-03-12'
    const into = { onCredit: true, status: 'cancelled', leftPesewas: 0, chargePesewas: null, roomPesewas: 584_000, byHand: true }
    expect(transferRefusal({ amountPesewas: 584_000, receivedOn: day, reference: 'GCB 1' }, into, day)).toBeNull()
    expect(transferRefusal({ amountPesewas: 584_001, receivedOn: day, reference: 'GCB 1' }, into, day)).toBe('That is more than the trip had left to pay (GH₵5,840.00).')
    const back = { settled: false, backPesewas: 1_000_000, byHand: true }
    expect(paybackRefusal({ amountPesewas: 1_000_000, sentOn: day, reference: 'GCB 2' }, back, day)).toBeNull()
    expect(paybackRefusal({ amountPesewas: 1_000_001, sentOn: day, reference: 'GCB 2' }, back, day)).toBe('That is more than the company has in by bank (GH₵10,000.00).')
    expect(paybackRefusal({ amountPesewas: 1, sentOn: day, reference: 'GCB 2' }, { ...back, backPesewas: 0 }, day)).toMatch(/no bank transfer to pay back/)
  })
  it('a booking still holding the charge, or a transfer, is not called refunded when Paystack\'s part went back', () => {
    const m = { paidPesewas: 584_000, netPesewas: 0, refundPendingPesewas: 0 }
    expect(statusAfterRefund('cancelled', m, true)).toBe('cancelled')
    expect(statusAfterRefund('cancelled', m)).toBe('refunded')
  })
})

describe('what the invoice and the booking page say', () => {
  it('one line, each tax in proportion, adding up', () => {
    const i = chargeInvoice({ chargePesewas: 792_000, totalPesewas: 1_584_000, taxes: [{ label: 'VAT', rateBp: 1500, amountPesewas: 206_609 }, { label: 'NHIL', rateBp: 250, amountPesewas: 34_435 }], cancelledOn: '2027-03-19', tripDate: '2027-03-20', daysBefore: 1 })
    expect(i.lines).toHaveLength(1)
    expect(i.taxes.map(t => t.amountPesewas)).toEqual([103_305, 17_218])
    expect(i.netPesewas + 103_305 + 17_218).toBe(792_000)
    expect(i.note).toContain('was cancelled on 2027-03-19, 1 day before it')
  })
  it('its receipts name the charge, not the trip, and only the part that goes back', () => {
    const r = { kind: 'payment' as const, brand: BRAND, sellerName: '82Brands', link: 'https://x.test/b', code: 'SNCH-ABC234', tripDate: '2027-03-20', amountPesewas: 792_000, reference: 'SNCH-ABC234-1', at: '2027-03-12', channel: 'mobile_money', paidPesewas: 792_000, refundedPesewas: 0, towardPesewas: 792_000, leftPesewas: 0, totalPesewas: 792_000, balanceDueDate: '2027-04-09', cancellationCharge: true }
    expect(receiptMessage(r).text).toContain('Paid of its cancellation charge: GH₵7,920.00 of GH₵7,920.00')
    expect(receiptMessage(r).text).not.toContain('Still to pay')
    expect(receiptSms(r)).toContain('of the GHS 7,920.00 cancellation charge')
    const over = { ...r, amountPesewas: 1_584_000, paidPesewas: 1_584_000, goingBack: 'overpaid' as const, goingBackPesewas: 792_000 }
    expect(receiptMessage(over).text).toContain('so GH₵7,920.00 of this payment is being refunded')
    expect(receiptMessage(over).text).not.toContain('refunded in full')
    expect(receiptSms(over)).toContain('GHS 7,920.00 of it is being refunded')
  })
  it('the page asks for what is left of the charge, then says it is paid', () => {
    expect(guestPayAmount({ status: 'cancelled', totalPesewas: 1_584_000, depositPesewas: 0, netPesewas: 200_000, cancelCharge: { leftPesewas: 592_000 } })).toBe(592_000)
    const n = nextUp({ status: 'cancelled', today: '2027-03-12', tripDate: '2027-03-20', dueWords: 'Fri 9 Apr', charge: { total: 'GH₵7,920', left: 'GH₵5,920' } })
    expect(n).toEqual({ title: 'Pay the cancellation charge by Fri 9 Apr', line: 'The booking terms keep GH₵7,920; GH₵5,920 is left to pay.', action: 'pay' })
    expect(nextUp({ status: 'cancelled', today: '2027-03-12', tripDate: '2027-03-20', charge: { total: 'GH₵7,920', left: null } }).action).toBe('plan-again')
  })
})
