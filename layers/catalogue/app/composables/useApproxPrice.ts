/**
 * Approximate pounds, dollars or euros beside cedis (#195). Asks for the daily
 * rate only in browsers set to the UK, the US or Canada, or the euro area, and
 * only after the page has loaded, so nothing blocks the first paint and
 * Ghanaian visitors never fetch it. Returns a formatter: about(pesewas).
 */
import type { Foreign, FxRates } from '../../shared/utils/fx'

/** One request for the rates per page, however many cards ask (#131 review) */
let pending: Promise<void> | null = null

export function useApproxPrice() {
  const currency = useState<Foreign | null>('fx-currency', () => null)
  const rates = useState<FxRates | null>('fx-rates', () => null)
  function loadRates() {
    if (!currency.value || rates.value || pending) return
    pending = $fetch<FxRates>('/api/fx')
      .then((r) => { rates.value = r })
      .catch(() => { rates.value = null })
      .finally(() => { pending = null })
  }
  onMounted(() => {
    if (currency.value === null) {
      // The guest's own choice (#131) first, then the browser's region (#195)
      let chosen: string | null = null
      try {
        chosen = localStorage.getItem(FX_CHOICE_KEY)
      }
      catch { /* storage off */ }
      currency.value = isForeign(chosen) ? chosen : chosen === FX_CEDIS_ONLY ? null : currencyForLocale(navigator.languages?.[0] ?? navigator.language)
    }
    loadRates()
  })
  // A currency chosen after the page loaded fetches the rate then
  watch(currency, loadRates)
  return (pesewas: number | null | undefined) => approxForeign(pesewas, currency.value, rates.value)
}
