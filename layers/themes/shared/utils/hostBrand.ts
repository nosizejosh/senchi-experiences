/**
 * The host brand add-on (#142, D38, D284). Pure: the server, the guest pages,
 * the back office and the tests share these rules. A host's brand may change
 * its logo, accent, accent text colour, heading font and corners on its own
 * storefront pages, and nothing else (the design system's Surfaces).
 * Money is integer pesewas.
 */
import { accountProblems, tidyAccount, wrap } from '../../../booking/shared/utils/corporate'
import { PDF_LINE } from '../../../booking/shared/utils/payouts'
import { percentOf } from '../../../catalogue/shared/utils/tax'
import { THEME_FONTS } from './themeRules'
import { contrastRatio, DEFAULT_THEME_TOKENS, mix, safeTokens, type ThemeTokens } from './themeSkin'

export const BRAND_RADII = ['0rem', '0.25rem', '0.5rem', '0.75rem', '1rem', '1.5rem'] as const

export interface BrandInput {
  logoUrl?: string | null
  accent: string
  accentInk: string
  headingFont: string
  radius: string
  billingName?: string | null
  billingAddress?: string | null
  billingTin?: string | null
  billingEmail?: string | null
}

/** What a guest page needs to draw a host's brand: nothing about billing */
export interface PublicBrand {
  name: string
  logo: string | null
  tokens: Pick<ThemeTokens, 'accent' | 'accentInk' | 'headingFont' | 'radius'>
}

/** The platform's own look, which a new brand starts from */
export const BRAND_START: BrandInput = { logoUrl: null, accent: DEFAULT_THEME_TOKENS.accent, accentInk: DEFAULT_THEME_TOKENS.accentInk, headingFont: DEFAULT_THEME_TOKENS.headingFont, radius: DEFAULT_THEME_TOKENS.radius }

const HEX = /^#[0-9A-F]{6}$/

/** Trimmed, colours and TIN in capitals, empty as null */
export function tidyBrand(b: BrandInput): Required<BrandInput> {
  const a = tidyAccount({ name: b.billingName ?? '', address: b.billingAddress, tin: b.billingTin, billingEmail: b.billingEmail })
  return {
    logoUrl: (b.logoUrl ?? '').trim() || null,
    accent: (b.accent ?? '').trim().toUpperCase(),
    accentInk: (b.accentInk ?? '').trim().toUpperCase(),
    headingFont: b.headingFont,
    radius: b.radius,
    billingName: a.name || null,
    billingAddress: a.address,
    billingTin: a.tin,
    billingEmail: a.billingEmail
  }
}

function safeLogo(url: string): boolean {
  if (url.length > 600) return false
  if (/^\/media\/[\w\-./]+$/.test(url)) return !url.includes('..')
  try {
    return new URL(url).protocol === 'https:'
  }
  catch {
    return false
  }
}

/**
 * The contrast a brand's colours reach: text on the accent, and the accent as
 * text on the white page. The site's own accent is held to the same two (it is
 * 4.43:1 on the muted surface, so that surface isn't part of the rule).
 */
export function brandContrast(accent: string, accentInk: string) {
  return {
    onAccent: contrastRatio(accentInk, accent),
    accentAsText: contrastRatio(accent, DEFAULT_THEME_TOKENS.background)
  }
}

export interface BrandProblem { field: string, message: string }

/** What's wrong with a tidied brand, in words; empty when it can be saved, and so go live (4.5:1, WCAG AA) */
export function brandProblems(b: Required<BrandInput>): BrandProblem[] {
  const out: BrandProblem[] = []
  if (b.logoUrl && !safeLogo(b.logoUrl)) out.push({ field: 'logoUrl', message: 'A logo link starting https://, or nothing' })
  const colours = HEX.test(b.accent) && HEX.test(b.accentInk)
  if (!HEX.test(b.accent)) out.push({ field: 'accent', message: 'A colour as #RRGGBB' })
  if (!HEX.test(b.accentInk)) out.push({ field: 'accentInk', message: 'A colour as #RRGGBB' })
  if (colours) {
    const c = brandContrast(b.accent, b.accentInk)
    if (c.onAccent < 4.5) out.push({ field: 'accentInk', message: `Text on the accent is ${c.onAccent.toFixed(2)}:1; it needs 4.5:1` })
    if (c.accentAsText < 4.5) out.push({ field: 'accent', message: `The accent on a white page is ${c.accentAsText.toFixed(2)}:1; it needs 4.5:1, so use a darker colour` })
  }
  if (!(THEME_FONTS as readonly string[]).includes(b.headingFont)) out.push({ field: 'headingFont', message: 'A heading font from the list' })
  if (!(BRAND_RADII as readonly string[]).includes(b.radius)) out.push({ field: 'radius', message: 'Corners from the list' })
  // Billing details follow the companies' rules (D223); the name may wait until the first invoice
  const a = accountProblems(tidyAccount({ name: b.billingName || 'Host', address: b.billingAddress, tin: b.billingTin, billingEmail: b.billingEmail }))
  const field: Record<string, string> = { name: 'billingName', address: 'billingAddress', tin: 'billingTin', billingEmail: 'billingEmail' }
  for (const p of a) out.push({ field: field[p.field] ?? p.field, message: p.message })
  return out
}

/**
 * The design system's variables a brand changes on its own pages: main buttons
 * and corners (guest buttons read these, not the theme's accent). The corners
 * keep the design system's steps around the chosen one. Focus, success,
 * warning, spacing and type sizes are never touched.
 */
export function brandStyle(tokens: PublicBrand['tokens']): string {
  const t = safeTokens(tokens)
  const step = (times: number) => `calc(${t.radius} * ${times})`
  return Object.entries({
    '--ds-primary': t.accent,
    '--ds-primary-hover': mix(t.accent, '#000000', 0.88),
    '--ds-on-primary': t.accentInk,
    '--ds-radius-s': step(0.5),
    '--ds-radius-m': step(1),
    '--ds-radius-l': step(1.5),
    '--ds-radius-xl': step(2)
  }).map(([k, v]) => `${k}: ${v}`).join('; ')
}

/** BRD-2027-0001: 82Brands' series for the add-on, apart from guests' and companies' INV */
export const brandInvoiceNumber = (year: number, seq: number) => `BRD-${year}-${String(seq).padStart(4, '0')}`
export const BRAND_INVOICE_RE = /^BRD-\d{4}-\d{4,}$/

export const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d

export interface BrandInvoiceInput { amountPesewas: number, from: string, to: string, po?: string | null }

/** What's wrong with an invoice before it is raised. The price is agreed with each host, so it is typed each time */
export function brandInvoiceProblems(i: BrandInvoiceInput): BrandProblem[] {
  const out: BrandProblem[] = []
  if (!Number.isInteger(i.amountPesewas) || i.amountPesewas < 100 || i.amountPesewas > 100_000_000) out.push({ field: 'amountPesewas', message: 'An amount from GH₵1 to GH₵1,000,000' })
  if (!isDay(i.from)) out.push({ field: 'from', message: 'A first day as YYYY-MM-DD' })
  if (!isDay(i.to)) out.push({ field: 'to', message: 'A last day as YYYY-MM-DD' })
  if (isDay(i.from) && isDay(i.to)) {
    const days = (Date.parse(`${i.to}T00:00:00Z`) - Date.parse(`${i.from}T00:00:00Z`)) / 86_400_000 + 1
    if (days < 1) out.push({ field: 'to', message: 'The last day is on or after the first' })
    else if (days > 366) out.push({ field: 'to', message: 'One invoice covers a year at most' })
  }
  if (i.po && !/^[A-Za-z0-9 /._#-]{1,40}$/.test(i.po)) out.push({ field: 'po', message: 'A purchase-order number of at most 40 letters, digits, spaces and / - . _ #' })
  return out
}

export interface BrandInvoiceContent {
  seller: { name: string, tin: string | null }
  buyer: { name: string, address: string | null, tin: string | null }
  po: string | null
  from: string
  to: string
  totalPesewas: number
  netPesewas: number
  taxes: Array<{ label: string, rateBp: number, amountPesewas: number }>
}

const grouped = (p: number) => {
  const [whole, part] = (Math.abs(p) / 100).toFixed(2).split('.')
  return `${p < 0 ? '-' : ''}${whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${part}`
}

/** The PDF's lines, as a company invoice lays them out (D224) */
export function brandInvoiceLines(i: { number: string, issuedOn: string, status: string, paidOn: string | null, voidReason: string | null, content: BrandInvoiceContent }): string[] {
  const c = i.content
  const w = Math.min(78, PDF_LINE)
  const money = (label: string, p: number) => `${label.padEnd(w - 14)}${grouped(p).padStart(14)}`
  const hang = (first: string, text: string) => wrap(text, PDF_LINE - first.length).map((l, n) => `${n ? ' '.repeat(first.length) : first}${l}`)
  return [
    ...(i.status === 'void' ? [...hang('VOID: ', i.voidReason ?? ''), ''] : []),
    `Invoice ${i.number}`,
    `Issued ${i.issuedOn}`,
    '',
    ...hang('From: ', `${c.seller.name}${c.seller.tin ? `, TIN ${c.seller.tin}` : ''}`),
    ...hang('To:   ', `${c.buyer.name}${c.buyer.tin ? `, TIN ${c.buyer.tin}` : ''}`),
    ...(c.buyer.address ? c.buyer.address.split(/\r?\n/).flatMap(a => hang('      ', a)) : []),
    ...(c.po ? [`Purchase order: ${c.po}`] : []),
    '',
    '-'.repeat(w),
    ...hang('', `Host brand add-on, ${c.from} to ${c.to}: your logo and colours on your own pages.`),
    '-'.repeat(w),
    money('Total', c.totalPesewas),
    ...(c.taxes.length
      ? [money('  of which, before taxes', c.netPesewas), ...c.taxes.map(t => money(`  ${t.label} ${percentOf(t.rateBp)}`, t.amountPesewas))]
      : ['  Includes no taxes or levies.']),
    '',
    i.status === 'paid' ? `Paid ${i.paidOn}. Thank you.` : i.status === 'void' ? 'This invoice is void.' : `Due by bank transfer. ${c.seller.name} gives you the account to pay into; quote ${i.number}.`,
    '',
    'Amounts in Ghana cedis.'
  ]
}
