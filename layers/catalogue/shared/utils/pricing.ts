/**
 * Guest price per unit (#28, TRD Pricing). All amounts are integer pesewas.
 *
 * - net_rate basis: partner's net rate plus our markup (default 15%), grossed
 *   up so Paystack's fee (1.95% in Ghana) comes out of the guest price, not
 *   our margin, then rounded up to the next whole cedi.
 * - commission basis: the partner's own public price, rounded up to the cedi;
 *   our commission (and the fee) comes out of the partner's share.
 *
 * Slice 2's pricing engine builds itineraries from this function; it must
 * stay the only place a guest unit price is worked out.
 */
export const PAYSTACK_FEE_GH = 0.0195

export interface PriceInput {
  rateBasis: 'net_rate' | 'commission' | string
  netRatePesewas: number | null | undefined
  publicPricePesewas: number | null | undefined
  markupPercent: number
}

const upToCedi = (pesewas: number) => Math.max(0, Math.ceil(pesewas / 100 - 1e-9) * 100)

export function guestPricePesewas(p: PriceInput): number | null {
  if (p.rateBasis === 'commission') {
    return p.publicPricePesewas == null ? null : upToCedi(p.publicPricePesewas)
  }
  if (p.netRatePesewas == null) return null
  const withMarkup = p.netRatePesewas * (1 + p.markupPercent / 100)
  return upToCedi(withMarkup / (1 - PAYSTACK_FEE_GH))
}

/** What we keep per unit after the partner and Paystack, for the admin's eyes only */
export function marginPesewas(p: PriceInput & { commissionPercent?: number | null }): number | null {
  const guest = guestPricePesewas(p)
  if (guest == null) return null
  const fee = Math.round(guest * PAYSTACK_FEE_GH)
  if (p.rateBasis === 'commission') {
    return Math.round(guest * (p.commissionPercent ?? 0) / 100) - fee
  }
  return guest - fee - (p.netRatePesewas ?? 0)
}
