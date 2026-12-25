/**
 * The modules every guest page downloads (home, both doors, a stay, the
 * planner, an occasion, Saved, gift cards, Help, a booking), kept in one file
 * by `nuxt.config.ts` (#827). Without this each is a request of its own, and
 * two dozen of them cost a slow phone about 0.2 s before the page is painted.
 * Scripts only: a component would take its styles along (#252).
 */
const GUEST_MODULES = [
  /\/layers\/themes\/shared\/utils\/(motion|occasions|occasionAddress|contact|storefront|themeSkin)\.ts$/,
  /\/layers\/themes\/app\/composables\/(useGuestPrefs|useGuestToast|useHostBrand|useThemeSkin)\.ts$/,
  /\/layers\/catalogue\/shared\/utils\/(savedLists|aiTraffic|intlFormat|money)\.ts$/,
  /\/layers\/catalogue\/app\/composables\/(useSaved|useSaveSheet)\.ts$/,
  /\/layers\/booking\/(shared\/utils\/(attribution|cameFrom)|app\/composables\/useCameFrom)\.ts$/,
  /\/node_modules\/(ohash|cookie-es|@iconify\/(vue|utils))\//,
  /\/node_modules\/@nuxt\/icon\/dist\/runtime\/components\/[\w-]+\.js$/,
  /\/node_modules\/nuxt\/dist\/(app\/composables\/(url|cookie)|components\/runtime\/lazy-hydrated-component)\.js$/
]

export const inGuestChunk = (id: string): boolean => {
  const path = id.replace(/\\/g, '/').split('?')[0]!
  return GUEST_MODULES.some(m => m.test(path))
}
