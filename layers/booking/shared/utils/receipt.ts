import { percentOf } from '../../../catalogue/shared/utils/tax'
import type { BrandNames } from '../../../themes/shared/utils/siteBrand'
import { brandLead, brandSignOff, brandSource, brandValues, siteBrand } from '../../../themes/shared/utils/siteBrand'
/**
 * The receipt a guest gets by email after each payment and each refund (#41,
 * D101). Pure and unit-tested: everything that names the brand (the site's
 * name, the seller, the link) is passed in from settings, never written here.
 * The booking code, amounts and dates only: no other guest's details.
 */

export interface ReceiptInput {
  /** A payment for an order in the flat (#66) */
  inStayOrder?: boolean
  kind: 'payment' | 'refund'
  /** The platform's name, short form and tagline (NUXT_PUBLIC_BRAND_*, D355) */
  brand: BrandNames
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
  /** Added to small refunds so Paystack would take them (#981, D390): they got it, and it is never still to pay */
  roundedUpPesewas?: number
  totalPesewas: number | null
  /** Left of it to pay, as checkout asks for it (`whatIsLeft()`, #918) */
  leftPesewas: number | null
  /** What counts as paid towards it: a goodwill given back since was still paid */
  towardPesewas: number
  /** When the rest is due, if anything is still to pay */
  balanceDueDate?: string | null
  /** This payment is going straight back: the booking had ended (late_payment) or it was more than needed (overpaid) */
  goingBack?: 'late_payment' | 'overpaid' | null
  /** How much of it goes back, when that is only a part (#632, D287) */
  goingBackPesewas?: number | null
  /** The booking was cancelled on credit and this is towards its charge (#632, D287): `totalPesewas` is then the charge */
  cancellationCharge?: boolean
  /** One person's part of a weather change that waits for the others' (#642, D288): kept only once every part is in */
  waitingPart?: boolean
  /**
   * A team budget's booking (#103, D220): the company's receipt says what it
   * paid for (up to the allowance for each person); a team member's says
   * theirs is what they chose beyond it
   */
  team?: { company: string, people: number, allowancePesewas: number, payer: 'company' | 'person', allowancesInThisPesewas?: number } | null
  /** Paid from a gift card (#62, D170): its last four characters; a refund of it goes back onto the card */
  giftCardLast4?: string | null
  /** The taxes in the booking's total (#549, D215), as the receipt shows them */
  taxes?: { lines: Array<{ label: string, rateBp: number, amountPesewas: number }>, more: boolean } | null
  /** A refund's part of those taxes (#568): what it takes back; null when it takes none back (a card taxed at its sale) */
  refundTaxes?: { lines: Array<{ label: string, rateBp: number, amountPesewas: number }>, more: boolean } | null
  /** A payment by a gift card taxed at its sale (#568, D225): say its taxes were charged when the card was bought */
  cardTaxedAtSale?: boolean
  /** 82Brands' TIN or VAT number, while VAT is on */
  vatNumber?: string | null
}

/**
 * Settings the receipt is built from, read when it is sent so a change at
 * go-live needs no release; anything missing means it isn't sent (D101:
 * never written into code, never a fallback)
 */
export function receiptSettings(env: Record<string, string | undefined> = process.env) {
  const from = String(env.NUXT_APP_NOTIFY_EMAIL || '').trim()
  // The name itself has a default, but a guest's receipt never goes out under one: it must be set (D101, D355)
  const brand = siteBrand(brandValues(env))
  const sellerName = String(env.NUXT_PUBLIC_SELLER_NAME || '').trim()
  const base = String(env.NUXT_APP_URL || '').trim().replace(/\/$/, '')
  const missing = [!from && 'NUXT_APP_NOTIFY_EMAIL', brandSource(brandValues(env)) === 'missing' && 'NUXT_PUBLIC_BRAND_NAME', !sellerName && 'NUXT_PUBLIC_SELLER_NAME', !base && 'NUXT_APP_URL'].filter(Boolean) as string[]
  return { from, brand, sellerName, base, missing }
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

const CHANNELS: Record<string, string> = { mobile_money: 'mobile money', card: 'card', bank: 'bank', bank_transfer: 'bank transfer', ussd: 'USSD', gift_card: 'gift card' }

/** Only a part of the payment goes back */
const isPart = (r: ReceiptInput) => r.goingBackPesewas != null && r.goingBackPesewas < r.amountPesewas

export function receiptMessage(r: ReceiptInput): { subject: string, text: string } {
  const lines: string[] = []
  if (r.kind === 'payment') {
    lines.push('Thank you. Your payment is in.', '')
    lines.push(`Booking: ${r.code}, for ${ghanaDate(r.tripDate)}`)
    const by = r.giftCardLast4 ? ` by gift card ending ${r.giftCardLast4}` : r.channel && CHANNELS[r.channel] ? ` by ${CHANNELS[r.channel]}` : ''
    lines.push(`Paid: ${cedis(r.amountPesewas)}${by} on ${ghanaDate(r.at)}`)
    lines.push(`Reference: ${r.reference}`)
    if (r.team) lines.push(...teamText(r.team, r.amountPesewas))
    const left = r.leftPesewas ?? 0
    if (r.goingBack && isPart(r)) {
      lines.push('', `${r.cancellationCharge ? 'The booking was cancelled, and this was more than its cancellation charge' : 'This was more than the booking needed'}, so ${cedis(r.goingBackPesewas!)} of this payment is being refunded. You will get another email when it is on its way.`)
    }
    else if (r.goingBack) {
      lines.push('', r.goingBack === 'late_payment'
        ? r.inStayOrder ? 'It came in after your order\'s time to pay ran out or its place had gone, or the order was already paid, so nothing more was ordered and this payment is being refunded in full. You will get another email when it is on its way.' : 'This booking had already ended, so this payment is being refunded in full. You will get another email when it is on its way.'
        : 'This was more than the booking needed, so this payment is being refunded in full. You will get another email when it is on its way.')
    }
    else if (r.waitingPart) {
      lines.push('', 'This is your part of a weather change. It goes ahead once everyone\'s part is in. If one is missing by the deadline, nothing changes and this payment goes back in full.')
    }
    else if (r.totalPesewas != null) {
      lines.push(r.cancellationCharge ? `The booking was cancelled. Paid of its cancellation charge: ${cedis(r.towardPesewas)} of ${cedis(r.totalPesewas)}` : `Paid so far: ${cedis(r.towardPesewas)} of ${cedis(r.totalPesewas)}`)
      if (left > 0 && r.balanceDueDate) lines.push(`Still to pay: ${cedis(left)} by ${ghanaDate(r.balanceDueDate)}`)
      lines.push(...taxText(r))
      if (r.cardTaxedAtSale) lines.push(`This payment of ${cedis(r.amountPesewas)} was by a gift card whose taxes were charged when the card was bought, so they aren't charged again.`)
    }
  }
  else {
    lines.push('Your refund is on its way.', '')
    lines.push(`Booking: ${r.code}, for ${ghanaDate(r.tripDate)}`)
    if (r.giftCardLast4) {
      lines.push(`Refunded: ${cedis(r.amountPesewas)} on ${ghanaDate(r.at)}, back onto the gift card ending ${r.giftCardLast4} that paid ${r.reference}`)
      lines.push('It is on the card now, ready to use again.')
    }
    else {
      lines.push(`Refunded: ${cedis(r.amountPesewas)} on ${ghanaDate(r.at)}, to the card or mobile money account that paid ${r.reference}`)
      lines.push('It can take a few working days to show, depending on your bank or network.')
    }
    lines.push(`Paid in all: ${cedis(r.paidPesewas)}; refunded in all: ${cedis(r.refundedPesewas + (r.roundedUpPesewas ?? 0))}`)
    lines.push(...refundTaxText(r))
  }
  lines.push('', `Your booking: ${r.link}`, '', `Sold by ${r.sellerName}${r.vatNumber ? `, TIN ${r.vatNumber}` : ''}.`, brandSignOff(r.brand))
  const subject = r.kind === 'payment'
    ? `Receipt: ${cedis(r.amountPesewas)} paid for ${r.code}${r.team?.payer === 'company' ? ` by ${r.team.company}` : ''}`
    : `Refund: ${cedis(r.amountPesewas)} for ${r.code}`
  return { subject, text: lines.join('\n') }
}

/** Who paid what on a team budget's booking (#103, D220) */
function teamText(t: NonNullable<ReceiptInput['team']>, amount: number): string[] {
  if (t.payer === 'person') return [`Your part beyond ${t.company}'s allowance of ${cedis(t.allowancePesewas)} a person. ${t.company} paid the rest.`]
  const within = Math.min(amount, Math.max(0, t.allowancesInThisPesewas ?? amount))
  const beyond = amount - within
  const people = `${t.people} ${t.people === 1 ? 'person' : 'people'}`
  return [
    `Paid by: ${t.company}, for the team.`,
    ...(within ? [`  Allowances, up to ${cedis(t.allowancePesewas)} a person for ${people}: ${cedis(within)}`] : []),
    ...(beyond ? [`  Beyond the allowances (the organiser's own choices, places not named yet, people without a share of their own, small amounts, or a share ${t.company} took on): ${cedis(beyond)}`] : []),
    'Each person who chose more than the allowance and paid it themselves has their own receipt.'
  ]
}

/** The taxes inside the booking's total (#549, D215), one line each */
function taxText(r: ReceiptInput): string[] {
  if (!r.taxes || (!r.taxes.lines.length && !r.taxes.more) || r.totalPesewas == null) return []
  const out = [`The total of ${cedis(r.totalPesewas)} includes:`]
  for (const t of r.taxes.lines) out.push(`  ${t.label} ${percentOf(t.rateBp)}: ${cedis(t.amountPesewas)}`)
  if (r.taxes.more) out.push(r.taxes.lines.length ? '  other taxes and levies' : '  taxes and levies')
  return out
}

/** The taxes a refund takes back (#568): its share of each, by its part of the total */
function refundTaxText(r: ReceiptInput): string[] {
  const t = r.refundTaxes
  if (!t || (!t.lines.length && !t.more)) return []
  const out = [`The refund of ${cedis(r.amountPesewas)} takes back:`]
  for (const l of t.lines) out.push(`  ${l.label} ${percentOf(l.rateBp)}: ${cedis(l.amountPesewas)}`)
  if (t.more) out.push(t.lines.length ? '  its share of other taxes and levies' : '  its share of the taxes and levies')
  return out
}

/** GHS 1,234.50: plain characters, so an SMS stays in the cheap 160-character encoding (GH₵ would cut it to 70) */
export function ghs(pesewas: number): string {
  return cedis(pesewas).replace('GH₵', 'GHS ').replace('−', '-')
}

/**
 * The receipt as an SMS (#44, D102) for a payer with no email: the
 * essentials and the link, no guest names. `sendSms()`'s caller passes it
 * through `gsmText()`; with a real link it is about 250–300 characters, two parts.
 */
export function receiptSms(r: ReceiptInput): string {
  let body: string
  if (r.kind === 'refund') {
    body = `Refund of ${ghs(r.amountPesewas)} for ${r.code} is on its way to the account that paid ${r.reference}. It can take a few working days.`
  }
  else {
    body = `${ghs(r.amountPesewas)} paid for ${r.code}${r.team ? (r.team.payer === 'company' ? ` by ${r.team.company.slice(0, 30)} for the team` : `, your part beyond ${r.team.company.slice(0, 30)}'s allowance`) : ''}, ref ${r.reference}.`
    if (r.goingBack && isPart(r)) body += ` ${ghs(r.goingBackPesewas!)} of it is being refunded.`
    else if (r.goingBack) body += r.goingBack === 'late_payment' ? ' The booking had ended, so this is being refunded in full.' : ' This was more than needed, so it is being refunded in full.'
    else if (r.waitingPart) body += ' It is your part of a weather change: if a part is missing by the deadline, it goes back in full.'
    else if (r.totalPesewas != null) {
      const left = r.leftPesewas ?? 0
      body += r.cancellationCharge ? ` Paid ${ghs(r.towardPesewas)} of the ${ghs(r.totalPesewas)} cancellation charge.` : ` Paid ${ghs(r.towardPesewas)} of ${ghs(r.totalPesewas)}.`
      if (left > 0 && r.balanceDueDate) body += ` ${ghs(left)} due by ${ghanaDate(r.balanceDueDate)}.`
    }
  }
  // Names come from settings: capped, so a long one can't push the receipt past two parts
  return `${brandLead(r.brand)}: ${body} Sold by ${r.sellerName.slice(0, 40)}. ${r.link}`
}
