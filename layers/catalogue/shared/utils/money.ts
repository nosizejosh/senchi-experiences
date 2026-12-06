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

const MODE: Record<string, string> = { instant: 'Instant', on_request: 'On request', quote: 'By quote', mixed: 'Instant and on request' }
export const bookingModeLabel = (mode: string | null | undefined) => (mode ? MODE[mode] : undefined) ?? ''
