/**
 * What guests see is cached for speed: the published records behind lists,
 * the sitemap and llms.txt (10 minutes) and the occasion pages (5 minutes).
 * A back office change clears those caches at once, so the next page load,
 * a fresh visit or a manual refresh, shows it (#177). Each instance keeps
 * its own cache unless NUXT_REDIS_URL is set; with one instance on Railway
 * that is the only one.
 */
const PREFIXES = [
  'cache:nitro:functions:geo-records',
  'cache:nitro:handlers:theme-by-slug',
  // The occasion page is a cached function since #504; both until every branch has it (#520)
  'cache:nitro:functions:theme-by-slug',
  'cache:nitro:handlers:themes-list'
]

export async function clearPublicCaches(): Promise<void> {
  const storage = useStorage()
  for (const prefix of PREFIXES) {
    try {
      const keys = await storage.getKeys(prefix)
      await Promise.all(keys.map(k => storage.removeItem(k)))
    }
    catch {
      // A cache that can't be cleared only means a few minutes of old data
    }
  }
}
