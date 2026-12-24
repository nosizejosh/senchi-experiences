import { product } from '~~/server/database/schema'

/**
 * The columns `stayRatesOf()` reads (#209, D320), for every query that feeds
 * the quote engine: a stay priced without them would cost the weekday rate
 * every night. Guest prices and dates only, never the partner's rates.
 */
export const stayRateColumns = {
  weekendNights: product.weekendNights,
  weekendGuestPricePesewas: product.weekendGuestPricePesewas,
  peakGuestPricePesewas: product.peakGuestPricePesewas,
  peakDates: product.peakDates,
  peakMinNights: product.peakMinNights
}
