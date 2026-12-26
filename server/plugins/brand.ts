/**
 * Says once at start-up when the platform's name isn't set as it should be (#870, D355).
 * NUXT_PUBLIC_APP_NAME and NUXT_APP_NAME are retired: read as the name for one release,
 * then removed (#870's follow-up).
 */
import { brandSource, siteBrand } from '../../layers/themes/shared/utils/siteBrand'

export default defineNitroPlugin(() => {
  const source = brandSource()
  if (source === 'retired') console.warn(`[brand] NUXT_PUBLIC_APP_NAME and NUXT_APP_NAME are retired: set NUXT_PUBLIC_BRAND_NAME instead. Until then the site's name is "${siteBrand().name}".`)
  if (source === 'missing') console.warn('[brand] NUXT_PUBLIC_BRAND_NAME isn\'t set: pages show the default name, and receipts and booking messages wait until it is.')
})
