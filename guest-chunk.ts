/**
 * The modules every guest page downloads (home, both doors, a stay, the
 * planner, an occasion, Saved, gift cards, Help, a booking), kept in one file
 * by `nuxt.config.ts` (#827). Without this each is a request of its own, and
 * two dozen of them cost a slow phone about 0.2 s before the page is painted.
 * Scripts only: a component would take its styles along (#252).
 */
const GUEST_MODULES = [
  /\/layers\/themes\/shared\/utils\/(appManifest|motion|occasions|occasionAddress|contact|storefront|themeSkin)\.ts$/,
  /\/layers\/themes\/app\/composables\/(useAppInstall|useGuestPrefs|useGuestToast|useHostBrand|usePageManifest|useThemeSkin)\.ts$/,
  /\/layers\/catalogue\/shared\/utils\/(savedLists|aiTraffic|intlFormat|money)\.ts$/,
  /\/layers\/catalogue\/app\/composables\/(useSaved|useSaveSheet)\.ts$/,
  /\/layers\/booking\/(shared\/utils\/(attribution|cameFrom)|app\/composables\/useCameFrom)\.ts$/,
  /\/node_modules\/(ohash|cookie-es|fnv1a-64|object-identity)\//,
  /\/node_modules\/nuxt\/dist\/(app\/composables\/(asyncData|cookie|fetch|ready|server-prefetch|url)|app\/(compat\/idle-callback|components\/client-only|diagnostics\/data|utils\/(debounce-tick|hash))|components\/runtime\/lazy-hydrated-component)\.js$/
]

export const inGuestChunk = (id: string): boolean => {
  const path = id.replace(/\\/g, '/').split('?')[0]!
  return GUEST_MODULES.some(m => m.test(path))
}
