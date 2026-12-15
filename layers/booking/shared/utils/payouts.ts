/**
 * Partner payouts (#46, D124): the sums, kept pure so the tests can run them.
 * All amounts are integer pesewas. Nothing here moves money.
 */

import type { PartnerTier } from '../../../catalogue/shared/utils/cancellation'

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

export interface OwedLine {
  units: number | null
  unitNetPesewas: number | null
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
  const full = (l.units ?? 0) * l.unitNetPesewas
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
  partner: string
  from: string
  to: string
  rows: { onDate: string, bookingCode: string, label: string, kind: string, units: number, unitNetPesewas: number, keepsPercent: number, amountPesewas: number, payout: string, status: string, paidOn: string | null, reference: string | null }[]
  totals: { owedPesewas: number, paidPesewas: number, stillOwedPesewas: number }
}

const KIND = { delivered: 'Delivered', late_cancel: 'Late cancellation' } as Record<string, string>

/** The statement as CSV: one row per stop, amounts in cedis, then the totals */
export function statementCsv(st: Statement): string {
  const lines = [
    csvRow(['date', 'booking', 'stop', 'what', 'units', 'unit_rate_ghs', 'partner_keeps_percent', 'amount_ghs', 'payout', 'status', 'paid_on', 'reference']),
    ...st.rows.map(r => csvRow([r.onDate, r.bookingCode, r.label, KIND[r.kind] ?? r.kind, r.units, plainCedis(r.unitNetPesewas), r.keepsPercent, plainCedis(r.amountPesewas), r.payout, r.status, r.paidOn ?? '', r.reference ?? ''])),
    csvRow(['total owed', '', '', '', '', '', '', plainCedis(st.totals.owedPesewas)]),
    csvRow(['total paid', '', '', '', '', '', '', plainCedis(st.totals.paidPesewas)]),
    csvRow(['still owed', '', '', '', '', '', '', plainCedis(st.totals.stillOwedPesewas)])
  ]
  return lines.join('\r\n') + '\r\n'
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}~` : s).padEnd(n)

/** The statement as fixed-width lines for the PDF */
export function statementLines(st: Statement): string[] {
  const head = `${'Date'.padEnd(11)}${'Booking'.padEnd(13)}${'Stop'.padEnd(30)}${'Units'.padStart(6)}${'Rate'.padStart(11)}${'Keeps'.padStart(7)}${'Amount GHS'.padStart(13)}  Paid`
  const rows = st.rows.map(r => `${r.onDate.padEnd(11)}${cut(r.bookingCode, 12)} ${cut(`${r.kind === 'late_cancel' ? '(cancelled) ' : ''}${r.label}`, 29)} ${String(r.units).padStart(5)}${grouped(r.unitNetPesewas).padStart(11)}${`${r.keepsPercent}%`.padStart(7)}${grouped(r.amountPesewas).padStart(13)}  ${r.paidOn ? `${r.paidOn} ${r.reference ?? ''}` : 'not yet'}`)
  const rule = '-'.repeat(head.length)
  return [
    `Partner: ${st.partner}`,
    `From: ${st.host}`,
    `Period: ${st.from} to ${st.to}`,
    '',
    head,
    rule,
    ...(rows.length ? rows : ['No stops on a payout this month.']),
    rule,
    `${'Owed for the month'.padEnd(78)}${grouped(st.totals.owedPesewas).padStart(13)}`,
    `${'Paid'.padEnd(78)}${grouped(st.totals.paidPesewas).padStart(13)}`,
    `${'Still owed'.padEnd(78)}${grouped(st.totals.stillOwedPesewas).padStart(13)}`,
    '',
    'Late cancellation: the share of the stop the partner keeps under the agreement.',
    'Amounts in Ghana cedis.'
  ]
}
