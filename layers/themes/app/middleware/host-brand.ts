import type { PublicBrand } from '../../shared/utils/hostBrandStyle'

/**
 * Loads which storefront pages show a host's brand before one is drawn, so
 * the header is right from the server's first paint (#142, D304). Named on
 * the occasion and experience pages only; asked once a visit (the list is
 * empty while no host has the add-on). If it can't be had, the page keeps
 * the site's own look and the next one asks again.
 */
export default defineNuxtRouteMiddleware(async () => {
  const brands = useHostBrands()
  if (brands.value) return
  const res = await useRequestFetch()<{ brands: Record<string, PublicBrand> }>('/api/brands', { timeout: 3000 }).catch(() => null)
  if (res) brands.value = res.brands
})
