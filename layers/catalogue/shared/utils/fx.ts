/**
 * Approximate pounds, dollars and euros beside cedi prices (#195), for guests
 * planning from abroad. Cedis stay the price charged; these are a guide from
 * a daily rate. Shown only to browsers set to the UK, the US or Canada, or the
 * euro area; Ghana and everyone else see cedis alone.
 */
import { formatNumber } from './intlFormat'
export type Foreign = 'GBP' | 'USD' | 'EUR'
/** A guest's own choice from "Planning from abroad?" (#131, D182), kept on the phone; it wins over the browser's region */
export const FX_CHOICE_KEY = 'senchi:fx'
/** Kept under FX_CHOICE_KEY when the guest chose cedis alone (#131): no guide, whatever the browser's region */
export const FX_CEDIS_ONLY = 'GHS'
export const isForeign = (v: unknown): v is Foreign => v === 'GBP' || v === 'USD' || v === 'EUR'
export interface FxRates { rates: Partial<Record<Foreign, number>>, updated: string | null }

const EURO = new Set(['AT', 'BE', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK'])

/** The currency for a browser language tag such as en-GB or fr-FR; null for Ghana and anywhere else */
export function currencyForLocale(tag: string | null | undefined): Foreign | null {
  const region = (tag ?? '').split(/[-_]/)[1]?.toUpperCase()
  if (!region) return null
  if (region === 'GB') return 'GBP'
  if (region === 'US' || region === 'CA') return 'USD'
  if (EURO.has(region)) return 'EUR'
  return null
}

const SIGN: Record<Foreign, string> = { GBP: '£', USD: '$', EUR: '€' }

/**
 * "about £22" for a cedi amount in pesewas and a rate in units of the foreign
 * currency per cedi. Under 10 rounds to the unit, above to the nearest 5 or 10,
 * so it never reads as more exact than it is. Null when there's no usable rate.
 */
export function approxForeign(pesewas: number | null | undefined, currency: Foreign | null, rates: FxRates | null | undefined): string | null {
  if (pesewas == null || pesewas <= 0 || !currency) return null
  const rate = rates?.rates?.[currency]
  if (!rate || !Number.isFinite(rate) || rate <= 0) return null
  const amount = (pesewas / 100) * rate
  const step = amount < 10 ? 1 : amount < 100 ? 1 : amount < 1000 ? 5 : 10
  const rounded = Math.max(1, Math.round(amount / step) * step)
  return `about ${SIGN[currency]}${formatNumber(rounded)}`
}

/** Pulls GBP, USD and EUR per cedi out of an open.er-api.com reply for base GHS; null if it isn't one */
export function parseErApi(body: unknown): FxRates | null {
  const b = body as { result?: string, base_code?: string, rates?: Record<string, unknown>, time_last_update_utc?: string }
  if (!b || b.result !== 'success' || b.base_code !== 'GHS' || !b.rates) return null
  const rates: FxRates['rates'] = {}
  for (const c of ['GBP', 'USD', 'EUR'] as Foreign[]) {
    const v = b.rates[c]
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) rates[c] = v
  }
  return Object.keys(rates).length ? { rates, updated: b.time_last_update_utc ?? null } : null
}
