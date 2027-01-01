/**
 * A public hunt from a guest's side (#1114, #1336): the one on sale as a
 * product, and the card on a booking with tickets to it. Drawn with the page,
 * so nothing moves when it arrives. What it sends: the booking's own token.
 */
import type { HuntCardView, PublicHunt } from '../../server/utils/huntCard'

/** The hunt on sale as this product, or null: any other product's page is as it was */
export const usePublicHunt = async (slug: string) => {
  const { data } = await useFetch<{ hunt: PublicHunt | null }>('/api/hunt-tickets', { query: { product: slug }, key: `hunt-sale-${slug}` })
  return computed(() => data.value?.hunt ?? null)
}

export async function useHuntCard (code: string, token: string) {
  const { data, refresh } = await useFetch<{ card: HuntCardView | null }>(`/api/hunt-tickets/${code}`, { query: { token }, key: `hunt-card-${code}` })
  return {
    card: computed(() => data.value?.card ?? null),
    refresh,
    back: async () => { data.value = await $fetch<{ card: HuntCardView | null }>(`/api/hunt-tickets/${code}/back`, { method: 'POST', body: { token } }) }
  }
}

/** What the Book sheet needs of a quote, as the planner hands it over */
export interface HuntQuote { bookable: boolean, hostPrices?: boolean, quoteAboveGuests?: number, guests?: number, totalPesewas: number | null, pricedTotalPesewas: number, depositPesewas: number | null, balancePesewas: number | null, balanceDueDate: string | null, discountPesewas?: number }
/** The price of these tickets, by the quote engine: the same one that books them */
export const quoteHunt = (request: Record<string, unknown>) => $fetch<HuntQuote>('/api/plan/quote', { method: 'POST', body: request })
/** A sys-admin may book before guests can, to test it (D69); the server decides it again */
export const bookingStaff = () => $fetch<{ user?: { role?: string } } | null>('/api/auth/get-session').then(s => s?.user?.role === 'sys-admin').catch(() => false)
