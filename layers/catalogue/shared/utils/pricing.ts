/**
 * Guest price per unit (#28, TRD Pricing). All amounts are integer pesewas.
 *
 * - net_rate basis: partner's net rate plus our markup (15% by default: System → Bookings, `PERCENT_RULES`), grossed
 *   up so Paystack's fee (1.95% in Ghana by default; System → Payments, #659) comes out of the guest price, not
 *   our margin, then rounded up to the next whole cedi.
 * - commission basis: the partner's own public price, rounded up to the cedi;
 *   our commission (and the fee) comes out of the partner's share.
 *
 * Slice 2's pricing engine builds itineraries from this function; it must
 * stay the only place a guest unit price is worked out.
 */
import { splitInclusive, type TaxKey, type TaxPart } from './tax'

/** Paystack's fee in Ghana as built (1.95%): the default of System → Payments' setting (#659, `feeRate()`), which callers pass in */
export const PAYSTACK_FEE_GH = 0.0195

export interface PriceInput {
  rateBasis: 'net_rate' | 'commission' | string
  netRatePesewas: number | null | undefined
  publicPricePesewas: number | null | undefined
  markupPercent: number
}

const upToCedi = (pesewas: number) => Math.max(0, Math.ceil(pesewas / 100 - 1e-9) * 100)

export function guestPricePesewas(p: PriceInput, fee = PAYSTACK_FEE_GH): number | null {
  if (p.rateBasis === 'commission') {
    return p.publicPricePesewas == null ? null : upToCedi(p.publicPricePesewas)
  }
  if (p.netRatePesewas == null) return null
  const withMarkup = p.netRatePesewas * (1 + p.markupPercent / 100)
  return upToCedi(withMarkup / (1 - fee))
}

/**
 * What we keep per unit, itemised (#549, D215): the guest price, the taxes in
 * it (prices include taxes; the taxes on the product's kind, `taxesFor()`),
 * Paystack's fee, what the partner is paid (net rate, or their price less our
 * commission), and what's left for 82Brands. For the admin's eyes only.
 */
export function marginParts(p: PriceInput & { commissionPercent?: number | null }, taxes: Array<{ key: TaxKey, label: string, rateBp: number }> = [], fee = PAYSTACK_FEE_GH): { guestPesewas: number, taxes: TaxPart[], feePesewas: number, partnerPesewas: number, keptPesewas: number } | null {
  const guest = guestPricePesewas(p, fee)
  if (guest == null) return null
  const split = splitInclusive(guest, taxes)
  const feePesewas = Math.round(guest * fee)
  const partner = p.rateBasis === 'commission' ? guest - Math.round(guest * (p.commissionPercent ?? 0) / 100) : (p.netRatePesewas ?? 0)
  const taxTotal = guest - split.netPesewas
  return { guestPesewas: guest, taxes: split.taxes, feePesewas, partnerPesewas: partner, keptPesewas: guest - taxTotal - feePesewas - partner }
}

/** What we keep per unit after taxes, the partner and Paystack, for the admin's eyes only */
export function marginPesewas(p: PriceInput & { commissionPercent?: number | null }, taxes: Array<{ key: TaxKey, label: string, rateBp: number }> = [], fee = PAYSTACK_FEE_GH): number | null {
  return marginParts(p, taxes, fee)?.keptPesewas ?? null
}
