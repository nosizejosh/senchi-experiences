/**
 * Keeps a gate's page for the road (#1307): the page, its photo and its code
 * go into the site's own offline stores (pwa-options.ts) the first time it
 * opens, so it is there with no signal even when it was the first page this
 * phone ever opened here. A private gate has an end: it is written down
 * beside it, and `dropEndedGates()` takes the page and its photos off this
 * phone when any page here is next opened after it (gateEnds.client.ts).
 */
import { dropKept, GATE_PHOTOS, GATES_KEPT, readEnds, writeEnds } from './gateEnds'

export async function keepGate(photos: string[], endsAt?: string) {
  try {
    if (!('caches' in window) || !('serviceWorker' in navigator)) return false
    // Before anything is kept, so nothing private is ever here without its end; not without a place to write it
    if (endsAt && !writeEnds({ ...readEnds(), [location.pathname]: { at: Date.parse(endsAt), photos } })) return false
    // The worker must be there to answer when there's no signal
    if (!await Promise.race([navigator.serviceWorker.ready, new Promise<null>(r => setTimeout(() => r(null), 15_000))])) return false
    // The full screen's own code, then every build file this page has used
    await import('../components/GateShow.vue')
    const files = [...new Set(performance.getEntriesByType('resource').map(e => e.name).filter(n => n.startsWith(`${location.origin}/_nuxt/`) && !n.includes('/_nuxt/builds/')))]
    const build = await caches.open('senchi-build')
    await Promise.all(files.map(async (f) => { if (!await build.match(f)) await build.add(f) }))
    await (await caches.open(GATES_KEPT)).add(new Request(location.pathname, { headers: { accept: 'text/html' } }))
    const kept = await caches.open(GATE_PHOTOS)
    await Promise.all(photos.map(async (p) => { if (!await kept.match(p)) await kept.add(p) }))
    return true
  }
  catch { return false /* no room, or no signal yet: the next opening tries again */ }
}
/** This page's, with the photos it had when it was kept: a link that has ended no longer says which */
export const dropGate = (photos: string[] = []) => dropKept(location.pathname, photos)
