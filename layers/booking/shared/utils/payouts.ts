/**
 * Partner payouts (#46, D124): the sums, kept pure so the tests can run them.
 * All amounts are integer pesewas. Nothing here moves money.
 */

import type { PartnerTier } from '../../../catalogue/shared/utils/cancellation'
import { nightGroups, type NightRate, type StayRates } from '../../../catalogue/shared/utils/stayRates'

/** The launch agreement's scale (D9), for a line with nothing copied and no partnership terms */
export const D9_PARTNER_SCALE: PartnerTier[] = [
  { minDaysBefore: 14, partnerKeepsPercent: 0 },
  { minDaysBefore: 7, partnerKeepsPercent: 50 },
  { minDaysBefore: 0, partnerKeepsPercent: 100 }
]

/**
 * What the partner is paid per unit (TRD Pricing): the net rate on a net-rate
 * agreement; on commission, the guest price less our commission (Paystack's
 * fee comes out of our share, as `marginPesewas()` counts it). Null when
 * there is no rate to go on.
 */
export function partnerUnitPesewas(p: { rateBasis: string, netRatePesewas: number | null, guestPricePesewas: number | null, commissionPercent: number | null }): number | null {
  if (p.rateBasis === 'commission') {
    if (p.guestPricePesewas == null) return null
    return p.guestPricePesewas - Math.round(p.guestPricePesewas * (p.commissionPercent ?? 0) / 100)
  }
  return p.netRatePesewas
}

/** Whole days from one date to another (YYYY-MM-DD), as the calendar counts them */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/** The share the partner keeps when the guest cancels this many days before (longest notice that applies) */
export function partnerKeeps(tiers: PartnerTier[] | null | undefined, daysBefore: number): number {
  const scale = [...(tiers?.length ? tiers : D9_PARTNER_SCALE)].sort((a, b) => b.minDaysBefore - a.minDaysBefore)
  const tier = scale.find(t => daysBefore >= t.minDaysBefore)
  return tier ? tier.partnerKeepsPercent : 100
}

/** Accra is on GMT all year: a date is the UTC date */
export const accraDate = (d: Date | number = Date.now()) => new Date(d).toISOString().slice(0, 10)

/** The Monday of the week a date falls in */
export function mondayOf(day: string): string {
  const d = new Date(`${day}T00:00:00Z`)
  const back = (d.getUTCDay() + 6) % 7
  return accraDate(d.getTime() - back * 86_400_000)
}

/**
 * The list a run builds: the Monday it belongs to, and the last day whose
 * delivered stops it takes (yesterday: on Monday morning, last Sunday).
 * A late cancellation is owed as soon as it happens.
 */
export function listWeek(today: string) {
  return { weekOf: mondayOf(today), upTo: accraDate(Date.parse(`${today}T00:00:00Z`) - 86_400_000) }
}

/**
 * What a partner is paid for a line (#209, D313): the total copied at submit
 * when a stay's nights had different rates, else units × the rate per unit.
 * Every sum of partner pay goes through here. Null with no rate or no units.
 */
export function lineNetPesewas(l: { units: number | null, unitNetPesewas: number | null, netPesewas?: number | null }): number | null {
  if (l.unitNetPesewas == null) return null
  return l.netPesewas ?? Math.max(0, l.units ?? 0) * l.unitNetPesewas
}

/**
 * What a partner is paid for a stay's nights at their own rates (#209). One
 * rate: that rate a unit, no total. More than one: the total for the rooms,
 * and its average a unit. Null when a rate it needs is missing.
 */
export function nightsNet(unit: Record<NightRate, number | null>, rates: StayRates | null, dates: string[], rooms: number | null): { unitNetPesewas: number | null, netPesewas: number | null } {
  const groups = nightGroups(0, rates, dates)
  const rows = groups.map(g => ({ nights: g.nights, net: unit[g.rate] }))
  if (rows.length <= 1) return { unitNetPesewas: rows.length ? rows[0]!.net : unit.weekday, netPesewas: null }
  if (rooms == null || rows.some(r => r.net == null)) return { unitNetPesewas: null, netPesewas: null }
  const net = rooms * rows.reduce((n, r) => n + r.nights * r.net!, 0)
  return { unitNetPesewas: Math.round(net / (rooms * dates.length)), netPesewas: net }
}

export interface OwedLine {
  units: number | null
  unitNetPesewas: number | null
  /** The whole line's rate when a stay's nights differ (#209); else units × the unit rate */
  netPesewas?: number | null
  onDate: string
  /** For a late cancellation: when the guest cancelled (Accra date) and the partner's copied terms */
  cancelledOn?: string | null
  partnerTerms?: PartnerTier[] | null
}

/**
 * What one stop owes its partner. Delivered: units × the partner's unit
 * rate. Cancelled by the guest: that, times the share the partner keeps for
 * the notice given (D9), rounded to the pesewa. Null when there is no rate.
 */
export function owedFor(kind: 'delivered' | 'late_cancel', l: OwedLine): { amountPesewas: number, keepsPercent: number } | null {
  if (l.unitNetPesewas == null) return null
  const full = lineNetPesewas(l)!
  if (kind === 'delivered') return { amountPesewas: full, keepsPercent: 100 }
  const keeps = partnerKeeps(l.partnerTerms, daysBetween(l.cancelledOn ?? l.onDate, l.onDate))
  return { amountPesewas: Math.round(full * keeps / 100), keepsPercent: keeps }
}

/** A statement month as YYYY-MM, and its first and last days */
export function statementMonth(month: string): { from: string, to: string } | null {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month)
  if (!m) return null
  const from = `${month}-01`
  const next = new Date(Date.UTC(Number(m[1]), Number(m[2]), 1))
  return { from, to: accraDate(next.getTime() - 86_400_000) }
}

export const PAYOUT_STATUS: Record<string, { label: string, color: 'neutral' | 'warning' | 'info' | 'success' | 'error' }> = {
  owed: { label: 'Owed', color: 'warning' },
  sending: { label: 'Sending', color: 'info' },
  awaiting_otp: { label: 'Waiting for the code', color: 'info' },
  paid: { label: 'Paid', color: 'success' },
  failed: { label: 'Failed: still owed', color: 'error' }
}

/** One CSV cell: quoted when needed, and a leading = + - @ made inert so a spreadsheet never runs it */
export function csvCell(v: string | number | null | undefined): string {
  let s = v == null ? '' : String(v)
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
export const csvRow = (cells: (string | number | null | undefined)[]) => cells.map(csvCell).join(',')

/** Cedis with two decimals and no sign, for CSVs and the statement's columns */
export const plainCedis = (p: number) => (p / 100).toFixed(2)
const grouped = (p: number) => (p / 100).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export interface Statement {
  host: string
  /** The payee's name: a partner, or an affiliate (#533, D228) */
  partner: string
  /** Whose statement it is; a partner's unless said. `host`: what 82Brands pays the host for its own stops (#730, D328) */
  /** `organiser`: a tour organiser's share (#992), paid as an affiliate's */
  /** `scout`: a scout's pay (#1107) */
  payee?: 'partner' | 'affiliate' | 'organiser' | 'host' | 'scout'
  from: string
  to: string
  rows: { onDate: string, bookingCode: string, label: string, kind: string, units: number, unitNetPesewas: number, keepsPercent: number, amountPesewas: number, payout: string, status: string, paidOn: string | null, method: string | null, reference: string | null, /** A host's own stop (#730): its price, and the taxes in it */ grossPesewas?: number | null, taxesPesewas?: number | null, /** 82Brands' commission on it (#731) */ chargePercent?: number | null, chargePesewas?: number | null }[]
  totals: { owedPesewas: number, paidPesewas: number, stillOwedPesewas: number }
  /** The payouts these stops are on, with withholding tax (#549, D216): due, withheld, sent */
  payouts?: { code: string, duePesewas: number, whtRateBp: number, withheldPesewas: number, /** From checkout (#67) */ splitPesewas?: number, /** A host's subscription (#731), and the months it was for */ chargePesewas?: number, charges?: { month: string, amountPesewas: number }[], sentPesewas: number, status: string }[]
}

const KIND = { delivered: 'Delivered', late_cancel: 'Late cancellation', affiliate: 'Affiliate share', tip: 'Tip reward', base: 'Base', transport: 'Transport and data', partner: 'Verified partner', first_booking: 'First booking', claw_back: 'Taken back' } as Record<string, string>
const HOW = { manual: 'mobile money', paystack: 'Paystack transfer', split: 'Paystack at checkout' } as Record<string, string>

/** The statement as CSV: one row per stop, amounts in cedis, then the totals */
export function statementCsv(st: Statement): string {
  const host = st.payee === 'host'
  const lines = [
    // A host's own (#730) has the same columns in the same places, its price and the taxes in it added at the end
    csvRow(['date', 'booking', 'stop', 'what', 'units', 'unit_rate_ghs', host ? 'kept_percent' : 'partner_keeps_percent', 'amount_ghs', 'payout', 'status', 'paid_on', 'paid_by', 'reference', ...(host ? ['your_price_ghs', 'taxes_ghs', 'commission_ghs'] : [])]),
    ...st.rows.map(r => csvRow([r.onDate, r.bookingCode, r.label, KIND[r.kind] ?? r.kind, r.units, plainCedis(r.unitNetPesewas), r.keepsPercent, plainCedis(r.amountPesewas), r.payout, r.status, r.paidOn ?? '', r.paidOn ? HOW[r.method ?? ''] ?? '' : '', r.reference ?? '', ...(host ? [plainCedis(r.grossPesewas ?? r.amountPesewas), plainCedis(r.taxesPesewas ?? 0), plainCedis(r.chargePesewas ?? 0)] : [])])),
    csvRow(['total owed', '', '', '', '', '', '', plainCedis(st.totals.owedPesewas)]),
    csvRow(['total paid', '', '', '', '', '', '', plainCedis(st.totals.paidPesewas)]),
    csvRow(['still owed', '', '', '', '', '', '', plainCedis(st.totals.stillOwedPesewas)]),
    // Withholding tax on each payout these stops are on (D216): due, the rate, withheld for GRA, sent
    ...(st.payouts ?? []).filter(p => p.withheldPesewas).map(p => csvRow([`payout ${p.code}`, 'withholding tax', `${p.whtRateBp / 100}%`, `due ${plainCedis(p.duePesewas)}`, '', '', '', plainCedis(-p.withheldPesewas), '', p.status, '', '', `${p.splitPesewas || p.chargePesewas ? 'after tax' : 'sent'} ${plainCedis(p.duePesewas - p.withheldPesewas)}`])),
    // 82Brands' subscription on each payout these stops are on (#731, D329)
    ...(st.payouts ?? []).flatMap(p => (p.charges ?? []).map(c => csvRow([`payout ${p.code}`, 'subscription to 82Brands', c.month, `due ${plainCedis(p.duePesewas)}`, '', '', '', plainCedis(-c.amountPesewas), '', p.status, '', '', `${p.status === 'paid' ? 'sent' : 'left to send'} ${plainCedis(p.sentPesewas)}`]))),
    // What the partner already had when guests paid (#67, D290)
    ...(st.payouts ?? []).filter(p => p.splitPesewas).map(p => csvRow([`payout ${p.code}`, 'paid at checkout', '', `due ${plainCedis(p.duePesewas)}`, '', '', '', plainCedis(-p.splitPesewas!), '', p.status, '', '', `sent ${plainCedis(p.sentPesewas)}`]))
  ]
  return lines.join('\r\n') + '\r\n'
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}~` : s).padEnd(n)

/** The widest line the PDF's A4 page holds in Courier 8.5 pt between its margins */
export const PDF_LINE = 98

/** The statement as fixed-width lines for the PDF: each stop on one line, how it was paid on the next, then its reference */
export function statementLines(st: Statement): string[] {
  if (st.payee === 'scout') return scoutStatementLines(st)
  const head = `${'Date'.padEnd(11)}${'Booking'.padEnd(13)}${'Stop'.padEnd(30)}${'Units'.padStart(6)}${'Rate'.padStart(11)}${'Keeps'.padStart(7)}${'Amount GHS'.padStart(13)}`
  // A tip's reward (#1374) has no booking: its words take that column too, and go on under themselves, as a place's name can be long
  const tipWide = 42
  const first = (r: Statement['rows'][number]) => r.kind === 'tip' ? cut(r.label, tipWide) : `${cut(r.bookingCode, 12)} ${cut(`${r.kind === 'late_cancel' ? '(cancelled) ' : ''}${r.label}`, 29)}`
  const rows = st.rows.flatMap(r => [
    `${r.onDate.padEnd(11)}${first(r)} ${String(r.units).padStart(6)}${grouped(r.unitNetPesewas).padStart(11)}${`${r.keepsPercent}%`.padStart(7)}${grouped(r.amountPesewas).padStart(13)}`,
    ...(r.kind === 'tip' && r.label.length > tipWide ? [`${' '.repeat(11)}${r.label.slice(tipWide - 1)}`.slice(0, PDF_LINE)] : []),
    ...(r.taxesPesewas ? [`${' '.repeat(11)}your price ${grouped(r.grossPesewas ?? 0)} less taxes ${grouped(r.taxesPesewas)}, which 82Brands pays`] : []),
    ...(r.chargePesewas ? [`${' '.repeat(11)}less 82Brands' ${r.chargePercent}% commission ${grouped(r.chargePesewas)}`] : []),
    `${' '.repeat(11)}${r.payout}: ${r.paidOn ? `paid ${r.paidOn} by ${HOW[r.method ?? ''] ?? 'hand'}` : 'not paid yet'}`,
    ...(r.paidOn && r.reference ? [`${' '.repeat(11)}ref ${r.reference}`.slice(0, PDF_LINE)] : [])
  ])
  const rule = '-'.repeat(head.length)
  const total = (label: string, p: number) => `${label.padEnd(head.length - 13)}${grouped(p).padStart(13)}`
  return [
    `${st.payee === 'affiliate' ? 'Affiliate' : st.payee === 'organiser' ? 'Tour organiser' : st.payee === 'host' ? 'Host' : 'Partner'}: ${st.partner}`,
    `From: ${st.payee === 'host' ? '82Brands' : st.host}`,
    `Period: ${st.from} to ${st.to}`,
    '',
    head,
    rule,
    ...(rows.length ? rows : [st.payee === 'affiliate' || st.payee === 'organiser' ? 'No earnings this month.' : 'No stops on a payout this month.']),
    rule,
    total('Owed for the month', st.totals.owedPesewas),
    total('Paid', st.totals.paidPesewas),
    total('Still owed', st.totals.stillOwedPesewas),
    ...((st.payouts ?? []).some(p => p.withheldPesewas)
      ? ['', 'Withholding tax, held back for GRA (a credit against your income tax):', ...(st.payouts ?? []).filter(p => p.withheldPesewas).flatMap(p => [
          total(`${p.code}: due`, p.duePesewas),
          total(`  withholding tax ${(p.whtRateBp / 100).toFixed(2).replace(/\.?0+$/, '')}%`, -p.withheldPesewas),
          total(`  ${p.splitPesewas || p.chargePesewas ? 'after tax' : p.status === 'paid' ? 'sent' : 'to send'}`, p.duePesewas - p.withheldPesewas)
        ])]
      : []),
    ...((st.payouts ?? []).some(p => p.chargePesewas)
      ? ['', 'Your subscription to 82Brands, taken off these payouts:', ...(st.payouts ?? []).filter(p => p.chargePesewas).flatMap(p => [
          ...(p.charges ?? []).map(c => total(`${p.code}: for ${c.month}`, -c.amountPesewas)),
          total(`  ${p.status === 'paid' ? 'sent' : 'left to send'}`, p.sentPesewas)
        ]), 'What you are owed above is before the subscription.']
      : []),
    ...((st.payouts ?? []).some(p => p.splitPesewas)
      ? ['', 'Paid to you by Paystack when the guests paid:', ...(st.payouts ?? []).filter(p => p.splitPesewas).flatMap(p => [
          total(`${p.code}: at checkout`, p.splitPesewas!),
          total(`  ${p.status === 'paid' ? 'sent after' : 'left to send'}`, p.sentPesewas)
        ]), ...((st.payouts ?? []).some(p => p.splitPesewas && p.status !== 'paid') ? ['Still owed above counts a whole payout until the rest of it is paid.'] : [])]
      : []),
    '',
    ...(st.payee === 'affiliate' || st.payee === 'organiser'
      ? [`Each earning is your share of one booking ${st.payee === 'organiser' ? 'from your trips or page' : 'that came by your link'}, dated by its trip day, once the`,
          'trip was completed. Earnings join a payout after their month ends, once they reach the smallest',
          'monthly payout; less carries to the next month.',
          ...(st.rows.some(r => r.kind === 'tip') ? ['A reward for a place you told us of is dated the day it was given, and joins the next payout.'] : [])]
      : st.payee === 'host'
      ? ['Your own stays and experiences, dated by their day. Each counts once the guest has paid in full and',
          'the day is over (a stay, once its guests leave), and the list is built every Monday, so the month\'s',
          'last days may join after it ends. Late cancellation: the share of the stop your terms kept.']
      : ['Each stop is dated by its trip day, a late cancellation too. It counts once it is on a payout:',
          'the list is built every Monday, so the month\'s last days may join after it ends.',
          'Late cancellation: the share of the stop the partner keeps under the agreement.']),
    'Amounts in Ghana cedis.'
  ]
}

const taxLines = (st: Statement, total: (label: string, p: number) => string) => (st.payouts ?? []).filter(p => p.withheldPesewas).flatMap(p => [
  total(`${p.code}: due`, p.duePesewas), total(`  withholding tax ${(p.whtRateBp / 100).toFixed(2).replace(/\.?0+$/, '')}%`, -p.withheldPesewas), total(`  ${p.status === 'paid' ? 'sent' : 'to send'}`, p.sentPesewas)])

/** A scout's (#1107): what earned each line takes the width a stop's units and rate do */
function scoutStatementLines(st: Statement): string[] {
  const wide = 66
  const row = (day: string, what: string, amount: string) => `${day.padEnd(11)}${cut(what, wide)}${amount.padStart(14)}`
  const total = (label: string, p: number) => `${label.padEnd(11 + wide)}${grouped(p).padStart(14)}`
  const rule = '-'.repeat(11 + wide + 14)
  const tax = taxLines(st, total)
  return [
    `Scout: ${st.partner}`, `From: ${st.host}`, `Period: ${st.from} to ${st.to}`, '',
    row('Date', 'What earned it', 'Amount GHS'), rule,
    ...(st.rows.length
      ? st.rows.flatMap(r => [
          row(r.onDate, r.label.slice(0, wide - 1), grouped(r.amountPesewas)),
          // A long name goes on under itself, so why a fee was taken back is never cut off
          ...(r.label.length >= wide ? [`${' '.repeat(11)}${r.label.slice(wide - 1)}`.slice(0, PDF_LINE)] : []),
          `${' '.repeat(11)}${[r.bookingCode, !r.payout ? 'not on a payout yet' : `${r.payout}: ${r.paidOn ? `paid ${r.paidOn} by ${HOW[r.method ?? ''] ?? 'hand'}, ref ${r.reference}` : 'not paid yet'}`].filter(Boolean).join(' - ')}`.slice(0, PDF_LINE)
        ])
      : ['Nothing earned this month.']),
    rule, total('Earned in the month', st.totals.owedPesewas), total('Paid', st.totals.paidPesewas), total('Still owed', st.totals.stillOwedPesewas),
    ...(tax.length ? ['', 'Withholding tax, held back for GRA (a credit against your income tax):', ...tax] : []),
    '', 'The base, transport and data are dated the last day of their month, and a first booking the day it',
    'was completed. A fee taken back is dated that day, and comes off the next payout.', 'Amounts in Ghana cedis.'
  ]
}
