/**
 * The receipt a guest gets by email after each payment and each refund (#41,
 * D101). Pure and unit-tested: everything that names the brand (the site's
 * name, the seller, the link) is passed in from settings, never written here.
 * The booking code, amounts and dates only: no other guest's details.
 */

export interface ReceiptInput {
  kind: 'payment' | 'refund'
  /** NUXT_APP_NAME */
  appName: string
  /** NUXT_PUBLIC_SELLER_NAME (D6, D62) */
  sellerName: string
  /** The booking page, with its signed token */
  link: string
  code: string
  /** The trip's first day, YYYY-MM-DD */
  tripDate: string
  /** The payment's or the refund's amount */
  amountPesewas: number
  /** The payment's reference (for a refund, the payment it came back from) */
  reference: string
  /** When it was paid, or when the refund was processed */
  at: Date | string
  /** mobile_money | card | … for a payment */
  channel?: string | null
  /** Paid on the booking so far, and refunded so far, after this */
  paidPesewas: number
  refundedPesewas: number
  totalPesewas: number | null
  /** What is still to pay, and by when; 0 or null when nothing */
  balancePesewas?: number | null
  balanceDueDate?: string | null
  /** The booking had ended (expired or cancelled), so this payment goes back */
  ended?: boolean
}

/** GH₵1,234.50 */
export function cedis(pesewas: number): string {
  const sign = pesewas < 0 ? '−' : ''
  const [whole, part] = (Math.abs(pesewas) / 100).toFixed(2).split('.')
  return `${sign}GH₵${whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${part}`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** 15 Dec 2026, in Ghana (GMT all year) */
export function ghanaDate(d: Date | string): string {
  const x = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00Z`) : new Date(d)
  return `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]} ${x.getUTCFullYear()}`
}

const CHANNELS: Record<string, string> = { mobile_money: 'mobile money', card: 'card', bank: 'bank', bank_transfer: 'bank transfer', ussd: 'USSD' }

export function receiptMessage(r: ReceiptInput): { subject: string, text: string } {
  const lines: string[] = []
  if (r.kind === 'payment') {
    lines.push('Thank you. Your payment is in.', '')
    lines.push(`Booking: ${r.code}, for ${ghanaDate(r.tripDate)}`)
    lines.push(`Paid: ${cedis(r.amountPesewas)}${r.channel && CHANNELS[r.channel] ? ` by ${CHANNELS[r.channel]}` : ''} on ${ghanaDate(r.at)}`)
    lines.push(`Reference: ${r.reference}`)
    if (r.totalPesewas != null) lines.push(`Paid so far: ${cedis(r.paidPesewas - r.refundedPesewas)} of ${cedis(r.totalPesewas)}`)
    if (r.ended) lines.push('', 'This booking had already ended, so this payment is being refunded in full. You will get a second email when it is on its way.')
    else if (r.balancePesewas && r.balanceDueDate) lines.push(`Still to pay: ${cedis(r.balancePesewas)} by ${ghanaDate(r.balanceDueDate)}`)
  }
  else {
    lines.push('Your refund is on its way.', '')
    lines.push(`Booking: ${r.code}, for ${ghanaDate(r.tripDate)}`)
    lines.push(`Refunded: ${cedis(r.amountPesewas)} on ${ghanaDate(r.at)}, to the card or mobile money account that paid ${r.reference}`)
    lines.push('It can take a few working days to show, depending on your bank or network.')
    lines.push(`Paid in all: ${cedis(r.paidPesewas)}; refunded in all: ${cedis(r.refundedPesewas)}`)
  }
  lines.push('', `Your booking: ${r.link}`, '', `Sold by ${r.sellerName}.`, r.appName)
  const subject = r.kind === 'payment'
    ? `Receipt: ${cedis(r.amountPesewas)} paid for ${r.code}`
    : `Refund: ${cedis(r.amountPesewas)} for ${r.code}`
  return { subject, text: lines.join('\n') }
}
