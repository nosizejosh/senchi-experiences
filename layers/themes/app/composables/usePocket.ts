import { POCKET_KEY, POCKET_TO, readPocket, type Pocket } from '../../shared/utils/keepOnPhone'

/**
 * What the app on this phone opens on (#980, D389): the plan or the booking
 * the guest put on the home screen, kept in localStorage and read by
 * public/open.js before anything else loads. It never leaves the phone.
 */
export function usePocket() {
  function read(): Pocket | null {
    try {
      return readPocket(localStorage.getItem(POCKET_KEY), new Date().toISOString().slice(0, 10))
    }
    catch {
      return null
    }
  }
  function put(p: Pocket) {
    if (!POCKET_TO.test(p.to)) return
    try {
      localStorage.setItem(POCKET_KEY, JSON.stringify(p))
    }
    catch { /* storage off: the app opens on the home page */ }
  }
  function empty() {
    try {
      localStorage.removeItem(POCKET_KEY)
    }
    catch { /* nothing kept */ }
  }
  /**
   * Keep a page and the build files it uses, so the app opens on it with no
   * signal: the worker keeps pages by their exact address, and this one may
   * never have been loaded at it (come to by a tap on the site, or back from
   * Paystack with its reference), or was loaded before the worker ran, as on
   * an iPhone app's first opening. Same stores as pwa-options.ts
   */
  async function keepPage(to: string) {
    try {
      if (!('caches' in window) || !navigator.serviceWorker) return
      if (!await Promise.race([navigator.serviceWorker.ready, new Promise<null>(r => setTimeout(() => r(null), 8000))])) return
      const files = [...new Set(performance.getEntriesByType('resource').map(e => e.name).filter(n => n.startsWith(`${location.origin}/_nuxt/`) && !n.includes('/_nuxt/builds/')))]
      const build = await caches.open('senchi-build')
      await Promise.all(files.map(async (f) => { if (!await build.match(f)) await build.add(f) }))
      await (await caches.open('senchi-trips')).add(new Request(to, { headers: { accept: 'text/html' } }))
    }
    catch { /* no room, or no signal: the app needs one opening with a signal */ }
  }
  return { read, put, empty, keepPage }
}
