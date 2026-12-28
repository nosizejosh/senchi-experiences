import type { PublicBrand } from '../../shared/utils/hostBrandStyle'
import { storefrontKey } from '../../shared/utils/storefront'

/** The brands of the storefront pages that show one, fetched once a visit by the host-brand middleware */
export const useHostBrands = () => useState<Record<string, PublicBrand> | null>('host-brands', () => null)

/** The host's brand on the page on screen, or null for the site's own (#142, D304) */
export function useHostBrand() {
  const route = useRoute()
  const brands = useHostBrands()
  return computed(() => {
    const key = storefrontKey(route.path)
    return key ? brands.value?.[key] ?? null : null
  })
}
