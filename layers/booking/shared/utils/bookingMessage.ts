/**
 * The quote and the booking, as an email or a text the host sends the guest
 * again (#378, D146). Pure and unit-tested (tests/unit/booking/booking-message.test.ts);
 * `sendBookingMessage()` sends it through the outbox (D88).
 */
import { cedis, ghanaDate } from './receipt'
import type { BrandNames } from '../../../themes/shared/utils/siteBrand'
import { brandLead, brandSignOff } from '../../../themes/shared/utils/siteBrand'

export type BookingMessageKind = 'quote' | 'booking'

/** Which message a booking can have sent again, or why not */
export function messageKindFor(status: string, kind: BookingMessageKind): string | null {
  if (kind === 'quote') return status === 'quoted' ? null : 'Only a quote waiting to be paid can be sent again.'
  return ['awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed'].includes(status) ? null : 'Only a booked day can be sent again as a booking.'
}

export interface BookingMessageInput {
  kind: BookingMessageKind
  brand: BrandNames
  sellerName: string
  link: string
  code: string
  firstName: string
  occasion: string
  date: string
  guests: number
  lines: Array<{ label: string, date: string, amountPesewas: number | null }>
  totalPesewas: number | null
  depositPesewas: number | null
  balancePesewas: number | null
  balanceDueDate: string | null
  quoteValidUntil: string | null
  quoteNote: string | null
  /** Left to pay, as checkout asks for it (`whatIsLeft()`, #918) */
  leftPesewas: number
  /** …and what counts as paid towards the total */
  towardPesewas: number
}

export function bookingMessage(m: BookingMessageInput): { subject: string, text: string } {
  const lines: string[] = [`Hello ${m.firstName},`, '']
  const people = `${m.guests} ${m.guests === 1 ? 'guest' : 'guests'}`
  if (m.kind === 'quote') {
    lines.push(`Here is your quote for ${m.occasion} on ${ghanaDate(m.date)}, for ${people}.`, '')
    for (const l of m.lines) lines.push(`- ${l.label}: ${l.amountPesewas ? cedis(l.amountPesewas) : 'included'}`)
    lines.push(`Total: ${cedis(m.totalPesewas ?? 0)}`, '')
    const inFull = m.depositPesewas != null && m.depositPesewas === m.totalPesewas
    lines.push(inFull
      ? `To book it, pay it in full by ${ghanaDate(m.quoteValidUntil ?? m.date)}.`
      : `To book it, pay the deposit of ${cedis(m.depositPesewas ?? 0)} by ${ghanaDate(m.quoteValidUntil ?? m.date)}${m.balancePesewas && m.balanceDueDate ? `, and the rest, ${cedis(m.balancePesewas)}, by ${ghanaDate(m.balanceDueDate)}` : ''}.`)
    if (m.quoteNote) lines.push('', m.quoteNote)
    lines.push('', `Your quote and how to pay: ${m.link}`)
  }
  else {
    lines.push(`Here is your booking ${m.code}: ${m.occasion} on ${ghanaDate(m.date)}, for ${people}.`, '')
    for (const l of m.lines) lines.push(`- ${l.label}, ${ghanaDate(l.date)}`)
    const left = m.leftPesewas
    lines.push('', left > 0
      ? `Paid so far: ${cedis(m.towardPesewas)} of ${cedis(m.totalPesewas ?? 0)}. Still to pay: ${cedis(left)}${m.balanceDueDate ? ` by ${ghanaDate(m.balanceDueDate)}` : ''}.`
      : `Paid in full: ${cedis(m.totalPesewas ?? 0)}.`)
    lines.push('', `Your booking: ${m.link}`)
  }
  lines.push('', `Sold by ${m.sellerName}.`, brandSignOff(m.brand))
  const subject = m.kind === 'quote' ? `Your quote for ${ghanaDate(m.date)}: ${cedis(m.totalPesewas ?? 0)}` : `Your booking ${m.code} for ${ghanaDate(m.date)}`
  return { subject, text: lines.join('\n') }
}

/** The same in one text message: what, when, what to pay and the link */
export function bookingSms(m: BookingMessageInput): string {
  if (m.kind === 'quote') {
    const inFull = m.depositPesewas != null && m.depositPesewas === m.totalPesewas
    return `${brandLead(m.brand)}: your quote for ${ghanaDate(m.date)} is ${cedis(m.totalPesewas ?? 0)}. ${inFull ? 'Pay in full' : `Pay ${cedis(m.depositPesewas ?? 0)}`} by ${ghanaDate(m.quoteValidUntil ?? m.date)} to book: ${m.link}`
  }
  const left = m.leftPesewas
  return `${brandLead(m.brand)}: booking ${m.code} for ${ghanaDate(m.date)}. ${left > 0 ? `${cedis(left)} to pay${m.balanceDueDate ? ` by ${ghanaDate(m.balanceDueDate)}` : ''}.` : 'Paid in full.'} ${m.link}`
}
