import { describe, expect, it } from 'vitest'
import { bookingMessage, bookingSms, messageKindFor, type BookingMessageInput } from '../../../layers/booking/shared/utils/bookingMessage'

const BRAND = { name: 'Show Up And Go', short: 'ShowUpGo', tagline: '' }

const base: BookingMessageInput = {
  kind: 'quote', brand: BRAND, sellerName: '82Brands', link: 'https://example.test/booking/SNCH-ABCDEF?token=t', code: 'SNCH-ABCDEF',
  firstName: 'Ama', occasion: 'Team day-out', date: '2027-01-29', guests: 15,
  lines: [{ label: 'Group transfer from Accra', date: '2027-01-29', amountPesewas: 300000 }, { label: 'Resort day pass with lunch', date: '2027-01-29', amountPesewas: 0 }],
  totalPesewas: 300000, depositPesewas: 150000, balancePesewas: 150000, balanceDueDate: '2027-01-22', quoteValidUntil: '2027-01-05', quoteNote: 'Bus leaves at 07:00.', towardPesewas: 0, leftPesewas: 300000
}

describe('which message can go again (#378, D146)', () => {
  it('the quote only while it waits to be paid; the booking once booked', () => {
    expect(messageKindFor('quoted', 'quote')).toBeNull()
    expect(messageKindFor('confirmed', 'quote')).toMatch(/Only a quote/)
    for (const s of ['awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed']) expect(messageKindFor(s, 'booking')).toBeNull()
    for (const s of ['requested', 'quoted', 'awaiting_payment', 'cancelled', 'refunded', 'expired']) expect(messageKindFor(s, 'booking')).toMatch(/booked day/)
  })
})

describe('the words (#378, D146)', () => {
  it('a quote: stops, total, deposit by the last day, the rest by the balance date, the note and the link', () => {
    const m = bookingMessage(base)
    expect(m.subject).toBe('Your quote for 29 Jan 2027: GH₵3,000.00')
    expect(m.text).toContain('Hello Ama,')
    expect(m.text).toContain('- Group transfer from Accra: GH₵3,000.00')
    expect(m.text).toContain('- Resort day pass with lunch: included')
    expect(m.text).toContain('pay the deposit of GH₵1,500.00 by 5 Jan 2027, and the rest, GH₵1,500.00, by 22 Jan 2027.')
    expect(m.text).toContain('Bus leaves at 07:00.')
    expect(m.text).toContain(`Your quote and how to pay: ${base.link}`)
    expect(m.text).toContain('Sold by 82Brands.')
  })
  it('a quote due in full says so', () => {
    expect(bookingMessage({ ...base, depositPesewas: 300000, balancePesewas: 0, balanceDueDate: null }).text).toContain('pay it in full by 5 Jan 2027.')
  })
  it('a booking: what is still to pay and by when, or paid in full', () => {
    const b = { ...base, kind: 'booking' as const, towardPesewas: 150000, leftPesewas: 150000 }
    expect(bookingMessage(b).subject).toBe('Your booking SNCH-ABCDEF for 29 Jan 2027')
    expect(bookingMessage(b).text).toContain('Paid so far: GH₵1,500.00 of GH₵3,000.00. Still to pay: GH₵1,500.00 by 22 Jan 2027.')
    expect(bookingMessage({ ...b, towardPesewas: 300000, leftPesewas: 0 }).text).toContain('Paid in full: GH₵3,000.00.')
    expect(bookingMessage(b).text).not.toContain('Bus leaves')
  })
  it('no contact details in the text beyond the first name', () => {
    expect(bookingMessage(base).text).not.toMatch(/@|\+233/)
  })
  it('the SMS: one message with what to pay and the link', () => {
    expect(bookingSms(base)).toBe(`ShowUpGo: your quote for 29 Jan 2027 is GH₵3,000.00. Pay GH₵1,500.00 by 5 Jan 2027 to book: ${base.link}`)
    expect(bookingSms({ ...base, kind: 'booking', towardPesewas: 300000, leftPesewas: 0 })).toBe(`ShowUpGo: booking SNCH-ABCDEF for 29 Jan 2027. Paid in full. ${base.link}`)
  })
})
