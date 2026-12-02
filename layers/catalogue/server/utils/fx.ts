/**
 * Daily cedi rates for approximate pounds, dollars and euros (#195). From the
 * Exchange Rate API's open access endpoint (no key; attribution in the guest
 * footer; updates once a day). Cached for six hours, served stale while it
 * refreshes; a failure isn't cached, so the next request tries again.
 */
const SOURCE = 'https://open.er-api.com/v6/latest/GHS'

export const loadFxRates = defineCachedFunction(async () => {
  const body = await $fetch(SOURCE, { timeout: 5000, retry: 0 })
  const rates = parseErApi(body)
  if (!rates) throw new Error('Exchange rate reply not usable')
  return rates
}, { name: 'fx-rates', maxAge: 6 * 60 * 60, swr: true })
