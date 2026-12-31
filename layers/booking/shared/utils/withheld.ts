/**
 * The withheld total for Finance (#555, D216): what 82Brands held back from
 * each payee in a month, to file and remit to GRA by the 15th of the next
 * month. Payees only (a partner organisation, or an affiliate that is a
 * person), never a guest or a booking. Integer pesewas. Pure, unit-tested.
 */
import { csvRow, plainCedis } from './payouts'

export interface WithheldCell {
  month: string
  /** partner: a partner organisation (its affiliate earnings too, D225); affiliate: an affiliate that is a person */
  payeeKind: 'partner' | 'affiliate'
  payeeId: string
  /** One of 82Brands' scouts (#1107): an affiliate to the payout, not to whoever files the return */
  scout?: boolean
  payee: string
  /** Its TIN or Ghana Card PIN for the return (#606, D257); null until a sys-admin adds it */
  tin: string | null
  /** Payouts and affiliate payments in the month that had tax withheld */
  payments: number
  /** What was due on those payments before withholding (what the tax was taken on), and what was held back */
  duePesewas: number
  withheldPesewas: number
  /** The rates used, in basis points, lowest first (one unless the settings changed in the month) */
  ratesBp: number[]
}

export interface WithheldMonth {
  month: string
  /** The 15th of the following month: the day GRA must have it */
  remitBy: string
  duePesewas: number
  withheldPesewas: number
  payees: WithheldCell[]
}

/** The 15th of the month after YYYY-MM */
export function remitBy(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  return `${next}-15`
}

/** Every month in the range, newest first, each with its payees by name; a month with nothing withheld is there with none */
export function withheldMonths(months: string[], cells: WithheldCell[]): WithheldMonth[] {
  return [...months].sort().reverse().map((month) => {
    const payees = cells.filter(c => c.month === month && c.withheldPesewas > 0).sort((a, b) => a.payee.localeCompare(b.payee) || a.payeeId.localeCompare(b.payeeId))
    return { month, remitBy: remitBy(month), duePesewas: payees.reduce((n, p) => n + p.duePesewas, 0), withheldPesewas: payees.reduce((n, p) => n + p.withheldPesewas, 0), payees }
  })
}

const rates = (bp: number[]) => bp.map(r => `${(r / 100).toFixed(2).replace(/\.?0+$/, '')}%`).join(' ')

/** The CSV Finance files from: one row per month and payee who had something withheld, then the month's total, amounts in cedis */
export function withheldCsv(rows: WithheldMonth[]): string {
  return [
    csvRow(['month', 'remit_by', 'payee', 'payee_tin', 'payee_kind', 'payments', 'due_ghs', 'rate', 'withheld_ghs']),
    ...[...rows].reverse().flatMap(m => [
      ...m.payees.map(p => csvRow([m.month, m.remitBy, p.payee, p.tin ?? '', p.scout ? 'scout' : p.payeeKind, p.payments, plainCedis(p.duePesewas), rates(p.ratesBp), plainCedis(p.withheldPesewas)])),
      csvRow([m.month, m.remitBy, 'total', '', '', m.payees.reduce((n, p) => n + p.payments, 0), plainCedis(m.duePesewas), '', plainCedis(m.withheldPesewas)])
    ])
  ].join('\r\n') + '\r\n'
}

/**
 * A payee's TIN for the withholding return (#606, D257): a GRA TIN, a capital
 * letter and 10 digits (C0012345678), or a Ghana Card PIN (GHA-123456789-0),
 * which replaced individuals' TINs from 1 April 2021. Capitals, no spaces;
 * null when it doesn't look like one.
 */
export function tidyPayeeTin(input: string): string | null {
  const t = input.toUpperCase().replace(/\s+/g, '')
  return /^[A-Z]\d{10}$/.test(t) || /^GHA-\d{9}-\d$/.test(t) ? t : null
}
