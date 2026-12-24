/**
 * The 82Brands Home's margin (#524, D188): what 82Brands keeps on partner
 * stops, which is the guest's price less the partner's net rate (D35). Pure,
 * so the sums are unit-tested. Integer pesewas.
 */
import { lineNetPesewas } from './payouts'


export interface MarginLine {
  /** The partner supplying the stop; null for a host's own product, which earns 82Brands no margin */
  supplierOrganizationId: string | null
  status: string
  units: number | null
  amountPesewas: number | null
  unitNetPesewas: number | null
  /** The line's total when a stay's nights have different rates (#209) */
  netPesewas?: number | null
}

/** Stops that don't count: the guest isn't paying for them, or never will */
const NO_MARGIN = new Set(['declined', 'cancelled', 'to_price'])

/**
 * Margin on one stop: what the guest pays for it less what the partner is paid.
 * Nothing for a host's own product, a stop booked before partner rates were
 * copied (#46), one without a price, or one that fell through. Never negative.
 */
export function lineMarginPesewas(l: MarginLine): number {
  if (!l.supplierOrganizationId || NO_MARGIN.has(l.status)) return 0
  if (l.amountPesewas == null || l.unitNetPesewas == null || l.units == null) return 0
  return Math.max(0, l.amountPesewas - lineNetPesewas(l)!)
}

/**
 * Margin on a booking: its stops added up, less the offer code's amount off,
 * which comes out of 82Brands' margin and never the partner's rate (#275,
 * D100). That can leave a booking below zero (a code on a stay of the host's
 * own, which earns no margin): the loss is real and is shown. A cancelled,
 * refunded or let-go booking keeps none (its money went back).
 */
export function bookingMarginPesewas(status: string, lines: MarginLine[], discountPesewas = 0): number {
  if (status === 'cancelled' || status === 'refunded' || status === 'expired') return 0
  return lines.reduce((n, l) => n + lineMarginPesewas(l), 0) - discountPesewas
}
