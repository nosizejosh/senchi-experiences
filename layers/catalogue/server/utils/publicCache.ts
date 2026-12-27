/**
 * What guests see is cached for speed: the published records behind lists,
 * the sitemap and llms.txt (10 minutes) and the occasion pages (5 minutes).
 * A back office change clears those caches at once, so the next page load,
 * a fresh visit or a manual refresh, shows it (#177). Each instance keeps
 * its own cache, in memory; with one instance on Railway that is the only one.
 */
const PREFIXES = [
  'cache:nitro:functions:geo-records',
  'cache:nitro:handlers:theme-by-slug',
  // The occasion page is a cached function since #504; both until every branch has it (#520)
  'cache:nitro:functions:theme-by-slug',
  'cache:nitro:handlers:themes-list'
]

/**
 * Part of the key everything below is kept under, and one higher after each
 * clear. A page being made while it clears finishes afterwards: it is then
 * kept under the number it started with, where nobody looks again (#906).
 */
let version = 0
export const publicVersion = () => `v${version}`

/** Clears what guests see, whatever changed: a product, a partner, a setting or an occasion just published */
export async function clearPublicCaches(): Promise<void> {
  version++
  const storage = useStorage()
  for (const prefix of PREFIXES) {
    try {
      const keys = await storage.getKeys(prefix)
      await Promise.all(keys.map(k => storage.removeItem(k)))
    }
    catch {
      // What stays is under an older number, so nobody is given it
    }
  }
}
