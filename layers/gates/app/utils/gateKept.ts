/**
 * Keeps a gate's page for the road (#1307): the page, its photo and its code
 * go into the site's own offline stores (pwa-options.ts) the first time it
 * opens, so it is there with no signal even when it was the first page this
 * phone ever opened here. `dropGate` takes one off again: a private gate goes
 * from the phone when its link stops.
 */
const PAGES = 'senchi-gates'
const PHOTOS = 'senchi-gate-photos'
export async function keepGate(photos: string[]) {
  try {
    if (!('caches' in window) || !('serviceWorker' in navigator)) return false
    // The worker must be there to answer when there's no signal
    if (!await Promise.race([navigator.serviceWorker.ready, new Promise<null>(r => setTimeout(() => r(null), 15_000))])) return false
    // The full screen's own code, then every build file this page has used
    await import('../components/GateShow.vue')
    const files = [...new Set(performance.getEntriesByType('resource').map(e => e.name).filter(n => n.startsWith(`${location.origin}/_nuxt/`) && !n.includes('/_nuxt/builds/')))]
    const build = await caches.open('senchi-build')
    await Promise.all(files.map(async (f) => { if (!await build.match(f)) await build.add(f) }))
    await (await caches.open(PAGES)).add(new Request(location.pathname, { headers: { accept: 'text/html' } }))
    const kept = await caches.open(PHOTOS)
    await Promise.all(photos.map(async (p) => { if (!await kept.match(p)) await kept.add(p) }))
    return true
  }
  catch { return false /* no room, or no signal yet: the next opening tries again */ }
}
export async function dropGate(photos: string[] = []) {
  try {
    await (await caches.open(PAGES)).delete(location.pathname, { ignoreSearch: true })
    const kept = await caches.open(PHOTOS)
    await Promise.all(photos.map(p => kept.delete(p, { ignoreSearch: true })))
  }
  catch { /* nothing kept */ }
}
