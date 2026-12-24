import { formatNumber } from './intlFormat'

/** GH₵ display for integer pesewas: 120000 → "GH₵1,200", 35050 → "GH₵350.50" */
export function formatCedis(pesewas: number | null | undefined): string | null {
  if (pesewas == null || !Number.isFinite(pesewas)) return null
  const cedis = pesewas / 100
  const digits = Number.isInteger(cedis) ? 0 : 2
  return `GH₵${formatNumber(cedis, { minimumFractionDigits: digits, maximumFractionDigits: digits }, 'en-GH')}`
}

const BASIS: Record<string, string> = { per_person: 'a person', group: 'a group', car: 'a car', night: 'a night' }
export const priceBasisLabel = (basis: string) => BASIS[basis] ?? ''

/** A product's price as every page writes it: "GH₵411 a person", or "from GH₵704 a night" when a stay's weekend or peak nights cost more (#209); null with no price */
export function unitPriceWords(p: { guestPricePesewas: number | null | undefined, priceBasis?: string | null, priceFrom?: boolean | null }): string | null {
  const price = formatCedis(p.guestPricePesewas)
  if (!price) return null
  return [p.priceFrom ? 'from' : '', price, priceBasisLabel(p.priceBasis ?? '')].filter(Boolean).join(' ')
}

const MODE: Record<string, string> = { instant: 'Instant', on_request: 'On request', quote: 'By quote', mixed: 'Instant and on request' }
export const bookingModeLabel = (mode: string | null | undefined) => (mode ? MODE[mode] : undefined) ?? ''
