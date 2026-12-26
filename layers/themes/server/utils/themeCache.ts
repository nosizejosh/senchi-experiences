/**
 * How an occasion's page is kept for guests: 5 minutes, then made again
 * behind the next visit. `clearThemeCaches()` finds it by the same name and
 * key: #880 changed the key in the route alone, and publishing stopped
 * reaching guests (#898).
 */
export const THEME_PAGE = {
  name: 'theme-by-slug',
  maxAge: 300,
  swr: true,
  // Prefixed: Nitro keeps the calls in flight in a plain object, so a slug
  // that is an Object property name (`/constructor`) found a "pending" call
  // that was never made and threw (#880, docs/learnings.md)
  getKey: (slug: string) => `slug-${slug}`
}

/**
 * Drop the cached occasion page, the themes list and the agent-facing records
 * (sitemap, llms.txt: loadGeoRecords()) so a publish shows at once (they cache
 * for 5 to 10 minutes). Nitro keeps a cached function's answer at
 * `nitro:functions:<name>:<key>.json` in the cache storage, the key as given,
 * and a cached handler's at `nitro:handlers:<name>:…`.
 */
export async function clearThemeCaches(slug: string) {
  const storage = useStorage('cache')
  const keys = [
    ...await storage.getKeys('nitro:handlers').catch(() => [] as string[]),
    ...await storage.getKeys(`nitro:functions:${THEME_PAGE.name}`).catch(() => [] as string[]),
    ...await storage.getKeys('nitro:functions:geo-records').catch(() => [] as string[])
  ]
  const page = `nitro:functions:${THEME_PAGE.name}:${THEME_PAGE.getKey(slug)}.`
  await Promise.all(keys
    .filter(k => k.startsWith(page) || k.startsWith('nitro:handlers:themes-list:') || k.startsWith('nitro:functions:geo-records'))
    .map(k => storage.removeItem(k)))
}
