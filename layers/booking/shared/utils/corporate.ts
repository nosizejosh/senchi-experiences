/**
 * Companies, rate cards and invoices (#63, D223, D224). Pure: the server, the
 * back office and the tests share these rules. Amounts are integer pesewas.
 */
import { PAYSTACK_FEE_GH } from '../../../catalogue/shared/utils/pricing'
import { percentOf, splitInclusive, type TaxKey } from '../../../catalogue/shared/utils/tax'
import { PDF_LINE } from './payouts'
import { amountRange, COMPANY_DEFAULTS, type CompanyRules } from './companyRules'
import type { BrandNames } from '../../../themes/shared/utils/siteBrand'
import { brandSignOff } from '../../../themes/shared/utils/siteBrand'

export interface Problem { field: string, message: string }

/** Ghana TINs are 11 characters (P0012345678, C0012345678, or a Ghana Card number GHA-123456789-0): capitals, digits and dashes */
export const TIN_RE = /^[A-Z0-9-]{6,20}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export interface AccountInput { name: string, address?: string | null, tin?: string | null, billingEmail?: string | null, notes?: string | null, active?: boolean, defaultAllowancePesewas?: number | null }


/** A company's details, tidied: trimmed, empty as null, the TIN in capitals */
export function tidyAccount(a: AccountInput): Required<AccountInput> {
  const t = (s: string | null | undefined) => (s ?? '').trim() || null
  return { name: (a.name ?? '').trim().replace(/\s+/g, ' '), address: t(a.address), tin: t(a.tin)?.toUpperCase().replace(/\s+/g, '') ?? null, billingEmail: t(a.billingEmail)?.toLowerCase() ?? null, notes: t(a.notes), active: a.active ?? true, defaultAllowancePesewas: a.defaultAllowancePesewas ?? null }
}

/** What's wrong with a company's details, in words; empty when they can be saved */
/** What's wrong with a company's details; its default allowance (#614, D253) inside System → Bookings' bounds, the same as a team budget's (#663) */
export function accountProblems(a: Required<AccountInput>, b: Pick<CompanyRules, 'teamMoneyMinPesewas' | 'teamMoneyMaxPesewas'> = COMPANY_DEFAULTS): Problem[] {
  const out: Problem[] = []
  if (a.name.length < 2 || a.name.length > 120) out.push({ field: 'name', message: 'The company\'s name, 2 to 120 characters' })
  if (a.address && a.address.length > 300) out.push({ field: 'address', message: 'An address of at most 300 characters' })
  if (a.tin && !TIN_RE.test(a.tin)) out.push({ field: 'tin', message: 'A TIN of 6 to 20 capital letters, digits and dashes (P0012345678, C0012345678)' })
  if (a.billingEmail && (a.billingEmail.length > 254 || !EMAIL_RE.test(a.billingEmail))) out.push({ field: 'billingEmail', message: 'An email address, or nothing' })
  if (a.notes && a.notes.length > 1000) out.push({ field: 'notes', message: 'Notes of at most 1,000 characters' })
  const al = a.defaultAllowancePesewas
  if (al != null && (!Number.isInteger(al) || al < b.teamMoneyMinPesewas || al > b.teamMoneyMaxPesewas)) out.push({ field: 'defaultAllowancePesewas', message: `An allowance from ${amountRange(b.teamMoneyMinPesewas, b.teamMoneyMaxPesewas)}, or nothing` })
  return out
}

// ---------------------------------------------------------------------------
// Rate cards (D223)
// ---------------------------------------------------------------------------

/**
 * The last day a card starting on `from` may run to: `months` on (System →
 * Bookings, 12 by default, #663), less a day (2027-01-01 → 2027-12-31). A day
 * with no twin that month (29 February, 31 January a month on) runs to the
 * last day of that month instead (2028-02-29 → 2029-02-28).
 */
export function lastCardDay(from: string, months = COMPANY_DEFAULTS.cardMaxMonths): string {
  const [y, m, d] = from.split('-').map(Number) as [number, number, number]
  const next = new Date(Date.UTC(y, m - 1 + months, d))
  const target = ((m - 1 + months) % 12 + 12) % 12
  // No twin that month: Date rolls on into the next, so step back to the month's last day
  if (next.getUTCMonth() !== target) next.setUTCDate(0)
  else next.setUTCDate(next.getUTCDate() - 1)
  return next.toISOString().slice(0, 10)
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const isDay = (d: string) => DAY.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d
/** Days from a to b inclusive */
export const daysInclusive = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000) + 1

/** `priceBasis`: what the page said the price is for (#1003) */
export interface CardInput { validFrom: string, validTo: string, note?: string | null, prices: Array<{ productId: string, unitPricePesewas: number, priceBasis?: string }> }
export interface CardSpan { id: string, validFrom: string, validTo: string }

/** What's wrong with a card's dates, note and prices (not their floors: `belowFloor()`); `others` are the company's other cards */
export function cardProblems(c: CardInput, others: CardSpan[], selfId: string | null = null, months = COMPANY_DEFAULTS.cardMaxMonths): Problem[] {
  const out: Problem[] = []
  if (!isDay(c.validFrom)) out.push({ field: 'validFrom', message: 'A first day as YYYY-MM-DD' })
  if (!isDay(c.validTo)) out.push({ field: 'validTo', message: 'A last day as YYYY-MM-DD' })
  if (isDay(c.validFrom) && isDay(c.validTo)) {
    if (c.validTo < c.validFrom) out.push({ field: 'validTo', message: 'The last day is on or after the first' })
    else if (c.validTo > lastCardDay(c.validFrom, months)) out.push({ field: 'validTo', message: months === 12 ? 'A card runs a year at most; agree the next year as a new card' : `A card runs ${months} ${months === 1 ? 'month' : 'months'} at most; agree the next as a new card` })
    const clash = others.find(o => o.id !== selfId && o.validFrom <= c.validTo && c.validFrom <= o.validTo)
    if (clash) out.push({ field: 'validFrom', message: `It overlaps the card from ${clash.validFrom} to ${clash.validTo}; one card at a time` })
  }
  if (c.note && c.note.length > 500) out.push({ field: 'note', message: 'A note of at most 500 characters' })
  if (!Array.isArray(c.prices) || c.prices.length < 1 || c.prices.length > 100) out.push({ field: 'prices', message: 'One to 100 prices' })
  else {
    if (new Set(c.prices.map(p => p.productId)).size !== c.prices.length) out.push({ field: 'prices', message: 'Each product once' })
    if (c.prices.some(p => !Number.isInteger(p.unitPricePesewas) || p.unitPricePesewas <= 0 || p.unitPricePesewas > 100_000_000)) out.push({ field: 'prices', message: 'Each price above GH₵0, to the pesewa' })
  }
  return out
}

/** What a product costs us per unit at a price: the partner's share (fixed by the catalogue), Paystack's fee and the taxes in it */
export interface FloorInput { partnerPesewas: number, taxes: Array<{ key: TaxKey, label: string, rateBp: number }>, /** Paystack's fee as a fraction (System → Payments, #659); 1.95% when not given */ fee?: number }

/** What we keep per unit at a card price: the price, less the taxes in it, Paystack's fee and the partner */
export function keptAt(pricePesewas: number, f: FloorInput): number {
  const split = splitInclusive(pricePesewas, f.taxes)
  return pricePesewas - (pricePesewas - split.netPesewas) - Math.round(pricePesewas * (f.fee ?? PAYSTACK_FEE_GH)) - f.partnerPesewas
}

/**
 * The lowest card price that loses nothing (D223): we keep at least 0 once
 * the taxes in it (today's settings), Paystack's fee and the partner's share
 * are out. Rounded up to the whole cedi, like guest prices.
 */
export function floorPrice(f: FloorInput): number {
  const rate = f.taxes.reduce((n, t) => n + t.rateBp, 0)
  const keep = 10000 / (10000 + rate) - (f.fee ?? PAYSTACK_FEE_GH)
  let p = Math.max(100, Math.ceil(f.partnerPesewas / keep / 100) * 100)
  while (keptAt(p, f) < 0) p += 100
  while (p > 100 && keptAt(p - 100, f) >= 0) p -= 100
  return p
}

/** The prices on a card below their floor, for the refusal: the product and the lowest price that loses nothing */
export function belowFloor(prices: CardInput['prices'], floors: Map<string, { name: string, floor: FloorInput }>): Array<{ productId: string, name: string, minPesewas: number }> {
  return prices.flatMap((p) => {
    const f = floors.get(p.productId)
    if (!f) return []
    // The floor is the whole cedi the page shows (D223), so the page and the server refuse the same prices
    const min = floorPrice(f.floor)
    return p.unitPricePesewas < min ? [{ productId: p.productId, name: f.name, minPesewas: min }] : []
  })
}

/** The card in force on a day, if any (cards never overlap) */
export function cardOn<T extends CardSpan>(cards: T[], day: string): T | null {
  return cards.find(c => c.validFrom <= day && day <= c.validTo) ?? null
}

/**
 * The quote's starting price for a stop on a company's booking (D223): the
 * last quote, else the card's price for the units (the line's, or the card
 * stop's own for a draft with none laid out), else the catalogue's
 * (`quotePrefill()` with the card's unit price in place of the catalogue's).
 */
export function cardPrefill(l: { amountPesewas: number | null, units: number | null, unitPricePesewas: number | null }, card: { unitPesewas: number, units: number | null } | null | undefined): number | null {
  if (l.amountPesewas != null) return l.amountPesewas
  if (card) {
    const n = l.units ?? card.units
    if (n != null) return card.unitPesewas * n
  }
  return l.unitPricePesewas != null && l.units != null ? l.unitPricePesewas * l.units : null
}

// ---------------------------------------------------------------------------
// Invoices (D224)
// ---------------------------------------------------------------------------

/** INV-2027-0001: one series for every host, a year at a time */
export const invoiceNumber = (year: number, seq: number) => `INV-${year}-${String(seq).padStart(4, '0')}`
export const INVOICE_RE = /^INV-\d{4}-\d{4,}$/

/** A purchase-order number as companies write it: letters, digits, spaces and / - . _ # */
export const PO_RE = /^[A-Za-z0-9 /._#-]{1,40}$/

/** A tax and its amount, as on an invoice */
export interface InvoiceTax { label: string, rateBp: number, amountPesewas: number }

/**
 * The company's share of a team trip split by its budget, as invoice lines
 * (#614, D253): the allowances in it and, apart, what is beyond them (as its
 * receipt shows them, D220). Each tax in the share is the booking's own in
 * proportion (share / total), and each line's part of it in proportion to
 * the line; the last line takes the rounding, so the lines add up to the
 * share and its taxes exactly.
 */
export function shareInvoice(o: { sharePesewas: number, totalPesewas: number, taxes: InvoiceTax[], allowancesPesewas: number | null, allowancePesewas: number, people: number, date: string }) {
  const share = Math.max(0, o.sharePesewas)
  const taxes = o.taxes.map(t => ({ ...t, amountPesewas: o.totalPesewas > 0 ? Math.round(t.amountPesewas * share / o.totalPesewas) : 0 }))
  const inAllowances = Math.min(share, Math.max(0, o.allowancesPesewas ?? share))
  const parts = [
    { label: `Team allowances, GHS ${(o.allowancePesewas / 100).toFixed(2)} each`, units: o.people, unitLabel: `${o.people} ${o.people === 1 ? 'person' : 'people'}`, amountPesewas: inAllowances },
    { label: 'Beyond the allowances', units: null, unitLabel: null, amountPesewas: share - inAllowances }
  ].filter(l => l.amountPesewas > 0)
  const lines = parts.map((l, n) => {
    const last = n === parts.length - 1
    const lineTaxes = taxes.map((t) => {
      const before = parts.slice(0, n).reduce((x, p) => x + (share > 0 ? Math.round(t.amountPesewas * p.amountPesewas / share) : 0), 0)
      return { ...t, amountPesewas: last ? t.amountPesewas - before : (share > 0 ? Math.round(t.amountPesewas * l.amountPesewas / share) : 0) }
    })
    return { ...l, date: o.date, netPesewas: l.amountPesewas - lineTaxes.reduce((x, t) => x + t.amountPesewas, 0), taxes: lineTaxes }
  })
  return { lines, totalPesewas: share, netPesewas: share - taxes.reduce((x, t) => x + t.amountPesewas, 0), taxes }
}

/** The words an invoice for a company's share carries (#614, D253): whose share it is, and that team members' own extras are not on it */
export const shareNote = (company: string) => `${company}'s share of the team's trip. Beyond the allowances: the organiser's own choices, places not named yet and people without a share of their own. Team members pay their own choices beyond the allowance themselves; those are not on this invoice.`

/**
 * A cancellation charge as an invoice (#632, D287): one line for what the
 * booking's own terms keep, with each tax in the trip's price in proportion
 * to it, as the monthly totals count the taxes in money that is kept (D215).
 */
export function chargeInvoice(o: { chargePesewas: number, totalPesewas: number, taxes: InvoiceTax[], cancelledOn: string, tripDate: string, daysBefore: number }) {
  const taxes = o.taxes.map(t => ({ label: t.label, rateBp: t.rateBp, amountPesewas: o.totalPesewas > 0 ? Math.round(t.amountPesewas * o.chargePesewas / o.totalPesewas) : 0 }))
  const netPesewas = o.chargePesewas - taxes.reduce((x, t) => x + t.amountPesewas, 0)
  return {
    lines: [{ label: 'Cancellation charge', date: o.cancelledOn, units: null, unitLabel: null, amountPesewas: o.chargePesewas, netPesewas, taxes }],
    totalPesewas: o.chargePesewas,
    netPesewas,
    taxes,
    note: `The trip on ${o.tripDate} was cancelled on ${o.cancelledOn}, ${o.daysBefore === 1 ? '1 day' : `${o.daysBefore} days`} before it. This is what its cancellation terms keep; nothing else is due for it.`
  }
}

export type InvoicePaid = 'paid' | 'part' | 'unpaid' | 'void' | 'ended'

/** Paid, part paid or unpaid, from what counts as paid (`received()`: read live, never stored); nothing is left on a booking that has ended */
export function invoicePaid(status: string, totalPesewas: number, receivedPesewas: number, ended = false): { state: InvoicePaid, leftPesewas: number } {
  if (status === 'void') return { state: 'void', leftPesewas: 0 }
  if (ended) return { state: 'ended', leftPesewas: 0 }
  const left = Math.max(0, totalPesewas - Math.max(0, receivedPesewas))
  return { state: left === 0 ? 'paid' : receivedPesewas > 0 ? 'part' : 'unpaid', leftPesewas: left }
}

export const PAID_WORDS: Record<InvoicePaid, string> = { paid: 'Paid', part: 'Part paid', unpaid: 'Unpaid', void: 'Void', ended: 'Booking ended' }

/** JSON with every object's keys sorted, so a copy read back from jsonb (which reorders keys) compares equal */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().filter(k => (v as Record<string, unknown>)[k] !== undefined).map(k => `${JSON.stringify(k)}:${canonicalJson((v as Record<string, unknown>)[k])}`).join(',')}}`
  return JSON.stringify(v ?? null)
}

/** A content key changes only when what the invoice says changes: the total, money off, taxes, deposit, balance, dates, lines or the buyer */
export function invoiceKey(c: Record<string, unknown>): string {
  const { seller: _s, ...rest } = c
  return canonicalJson(rest)
}

interface PdfContent {
  seller: { name: string, tin: string | null }
  buyer: { name: string, address: string | null, tin: string | null }
  po: string | null
  booking: { code: string, occasion: string, date: string, nights: number | null, guests: number }
  lines: Array<{ label: string, date: string, units: number | null, unitLabel: string | null, amountPesewas: number, netPesewas: number }>
  discountPesewas: number
  totalPesewas: number
  netPesewas: number
  taxes: Array<{ label: string, rateBp: number, amountPesewas: number }>
  depositPesewas: number | null
  balancePesewas: number | null
  balanceDueDate: string | null
  payBy: string | null
  terms: string | null
  /** An invoice for a company's share of a team trip (#614, D253): what it covers */
  note?: string | null
}

const grouped = (p: number) => (p / 100).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}~` : s).padEnd(n)

/** A long unbroken string (a link) in pieces that fit the PDF's line; joined, they are the string again */
export function pieces(s: string, width = PDF_LINE): string[] {
  const out: string[] = []
  for (let i = 0; i < s.length; i += width) out.push(s.slice(i, i + width))
  return out
}

/**
 * The invoice as fixed-width lines for the PDF (A4, Courier): who, what, each
 * line with its taxes, the totals, when to pay, and where it stands. Long
 * names, addresses and reasons wrap; the pay link is cut into whole pieces
 * (never shortened), and goes once the booking has ended or is paid.
 */
export function invoiceLines(i: { number: string, issuedOn: string, status: string, voidReason?: string | null, replacedBy?: string | null, content: PdfContent }, paid: { state: InvoicePaid, receivedPesewas: number, leftPesewas: number, outOfDate?: number | null, creditDueOn?: string | null }, link: string | null = null, ended = false): string[] {
  const c = i.content
  const w = 78
  const money = (label: string, p: number) => `${label.padEnd(w - 14)}${grouped(p).padStart(14)}`
  const head = `${'Date'.padEnd(11)}${'Item'.padEnd(40)}${'Units'.padStart(13)}${'Amount GHS'.padStart(14)}`
  const rule = '-'.repeat(w)
  const hang = (first: string, text: string) => wrap(text, PDF_LINE - first.length).map((l, n) => `${n ? ' '.repeat(first.length) : first}${l}`)
  const state = paid.state === 'void'
    ? 'This invoice is void.'
    : paid.outOfDate != null ? `Out of date: the company's share is now GHS ${grouped(paid.outOfDate)}. Ask for the new invoice.`
    : ended || paid.state === 'ended' ? 'This booking has ended: nothing more is due on it.'
      : paid.state === 'paid' ? 'Paid in full. Thank you.' : `Left to pay: GHS ${grouped(paid.leftPesewas)}.`
  return [
    ...(i.status === 'void' ? [...hang('VOID: ', `${i.voidReason ?? ''}${i.replacedBy ? ` Replaced by ${i.replacedBy}.` : ''}`), ''] : []),
    `Invoice ${i.number}`,
    `Issued ${i.issuedOn}`,
    '',
    ...hang('From: ', `${c.seller.name}${c.seller.tin ? `, TIN ${c.seller.tin}` : ''}`),
    ...hang('To:   ', `${c.buyer.name}${c.buyer.tin ? `, TIN ${c.buyer.tin}` : ''}`),
    ...(c.buyer.address ? c.buyer.address.split(/\r?\n/).flatMap(a => hang('      ', a)) : []),
    ...(c.po ? [`Purchase order: ${c.po}`] : []),
    '',
    ...hang('', `Booking ${c.booking.code}: ${c.booking.occasion}, ${c.booking.date}${c.booking.nights ? `, ${c.booking.nights} ${c.booking.nights === 1 ? 'night' : 'nights'}` : ''}, ${c.booking.guests} ${c.booking.guests === 1 ? 'guest' : 'guests'}`),
    ...(c.note ? ['', ...wrap(c.note, w)] : []),
    '',
    head,
    rule,
    ...c.lines.map(l => `${l.date.padEnd(11)}${cut(l.label, 39)} ${cut(l.unitLabel?.replace(/ for \d+ (person|people)$/, '') ?? (l.units != null ? String(l.units) : ''), 12).trimEnd().padStart(12)} ${grouped(l.amountPesewas).padStart(14)}`),
    rule,
    ...(c.discountPesewas ? [money('Before money off', c.totalPesewas + c.discountPesewas), money('Money off', -c.discountPesewas)] : []),
    money('Total', c.totalPesewas),
    ...(c.taxes.length
      ? [money('  of which, before taxes', c.netPesewas), ...c.taxes.map(t => money(`  ${t.label} ${percentOf(t.rateBp)}`, t.amountPesewas))]
      : [`  Includes no taxes or levies.`]),
    '',
    // On credit (#583, D254): the whole amount by its day, whatever the invoice said of a deposit when issued
    ...(paid.creditDueOn
      ? [`On credit: due in full by ${paid.creditDueOn}.`]
      : c.depositPesewas != null && c.balancePesewas
        ? [money('Deposit', c.depositPesewas), money(`Balance${c.balanceDueDate ? `, due by ${c.balanceDueDate}` : ''}`, c.balancePesewas)]
        : [`Due in full${c.payBy ? ` by ${c.payBy}` : ''}.`]),
    ...(!paid.creditDueOn && c.payBy && c.depositPesewas != null && c.balancePesewas ? [`The deposit secures the day; pay it by ${c.payBy}.`] : []),
    '',
    `Received so far: GHS ${grouped(paid.receivedPesewas)}. ${state}`,
    ...(link && !ended && paid.state !== 'paid' && paid.state !== 'void' ? ['', 'Pay by mobile money or card at:', ...pieces(link)] : []),
    ...(c.terms ? ['', ...wrap(c.terms, w)] : []),
    ...(c.taxes.length ? ['', 'Prices include taxes and levies; each is shown above. Amounts in Ghana cedis.'] : ['', 'Amounts in Ghana cedis.'])
  ]
}

/** Words wrapped to a width; a word longer than the width is cut into whole pieces, never shortened */
export function wrap(s: string, width: number): string[] {
  const out: string[] = []
  let line = ''
  for (const word of s.split(/\s+/).filter(Boolean)) {
    if ((line ? `${line} ${word}` : word).length > width) {
      if (line) out.push(line)
      const parts = pieces(word, width)
      out.push(...parts.slice(0, -1))
      line = parts.at(-1)!
    }
    else line = line ? `${line} ${word}` : word
  }
  if (line) out.push(line)
  return out
}

// ---------------------------------------------------------------------------
// Emailing an invoice (#584, D255)
// ---------------------------------------------------------------------------

/** An invoice can be emailed at most once in this many minutes */
export const INVOICE_RESEND_MINUTES = 10

/**
 * The email that carries an invoice to the company's billing email (D255):
 * who it's for, the booking, the total and what's left (with the day it's
 * due on credit), and the pay link while money is left. Never the guest's
 * name or contact. Plain text; the PDF goes as an attachment.
 */
export function invoiceEmail(i: { number: string, company: string, seller: string, brand: BrandNames, code: string, occasion: string, date: string, totalPesewas: number, leftPesewas: number, dueOn: string | null, link: string | null, /** The charge of a cancelled booking on credit (#632) */ cancellation?: boolean }) {
  const gh = (p: number) => `GH₵${grouped(p)}`
  const text = [
    `Hello ${i.company},`,
    '',
    `Attached is invoice ${i.number} for ${i.cancellation ? 'the cancellation charge of ' : ''}booking ${i.code}: ${i.occasion} on ${i.date}.`,
    '',
    `Total: ${gh(i.totalPesewas)}.`,
    i.leftPesewas > 0 ? `Left to pay: ${gh(i.leftPesewas)}${i.dueOn ? `, due by ${i.dueOn}` : ''}.` : 'It is paid in full. Thank you.',
    ...(i.leftPesewas > 0 && i.link ? ['', `Pay by mobile money or card: ${i.link}`] : []),
    '',
    `Sold by ${i.seller}.`,
    '',
    brandSignOff(i.brand)
  ].join('\n')
  return { subject: `Invoice ${i.number} for ${i.code} from ${i.seller}`, text }
}
