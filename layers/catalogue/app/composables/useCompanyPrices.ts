import type { Ref } from 'vue'
import { COMPANY_LINK_FORGOTTEN, companyToken } from '../../../booking/shared/utils/companyLink'

/**
 * The company's agreed prices per unit on the plan's day, by product slug
 * (#641, D285), for the lists that show a stop's price beside the total.
 * Empty without a company's booking link on this phone, on a day its card
 * doesn't cover, for a group's shared plan (`on` false), or with no signal:
 * the lists then show the usual prices, as they do for anyone. Asked again
 * when the signal is back; dropped at once when the day changes or the link
 * is forgotten, so a list never keeps a price the total has let go. The
 * total always comes from the quote (D39).
 */
export function useCompanyPrices(date: Ref<string>, on: Ref<boolean>) {
  const prices = ref<Record<string, number>>({})
  let asked = 0
  async function load() {
    const n = ++asked
    prices.value = {}
    const company = on.value ? companyToken() : undefined
    if (!company) return
    // A link that ended is forgotten by the quote (410), which says so; here the usual prices simply show
    const r = await $fetch<{ prices: Record<string, number> }>('/api/plan/company-prices', { method: 'POST', body: { company, date: date.value } }).catch(() => null)
    if (n === asked) prices.value = r?.prices ?? {}
  }
  watch([date, on], load)
  onMounted(() => {
    window.addEventListener('online', load)
    window.addEventListener(COMPANY_LINK_FORGOTTEN, load)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('online', load)
    window.removeEventListener(COMPANY_LINK_FORGOTTEN, load)
  })
  /** A stop's price as this person pays it: the company's, else the usual */
  const priceOf = (slug: string, usual: number | null) => prices.value[slug] ?? usual
  /** Whether a stop's price is the company's own */
  const isAgreed = (slug: string) => prices.value[slug] != null
  return { priceOf, isAgreed }
}
