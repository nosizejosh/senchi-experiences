/**
 * What the phone remembers of a trail (#128, D306): which treasures it has
 * found, in this browser only, and the trail kept for a walk with no signal.
 * Never a place, a picture or a time, and nothing is sent.
 */
import type { GuestTrail } from '../../shared/utils/trail'
import { photoSrc } from '../../../catalogue/shared/utils/photos'

const key = (slug: string) => `senchi:trail:${slug}`
export function readFound (slug: string): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(key(slug)) || '[]')
    return new Set(Array.isArray(v) ? v.filter(x => typeof x === 'string') : [])
  }
  catch {
    return new Set()
  }
}
export function keepFound (slug: string, found: Set<string>) {
  try {
    if (found.size) localStorage.setItem(key(slug), JSON.stringify([...found]))
    else localStorage.removeItem(key(slug))
  }
  catch { /* storage off: it lasts while the page is open */ }
}

/** The width a treasure's photo is shown and kept at: one address, so the kept copy is the one shown */
export const treasurePhoto = (src: string) => photoSrc(src, 800)

/**
 * Keeps the trail for the walk: its page and its code go straight into the
 * site's own offline stores (pwa-options.ts), so it opens with no signal even
 * when this is the first page the guest ever opened. Photos can only be kept
 * by the site's worker, which runs from the second page on; `photos` says how
 * many it really has. A recording needs a signal; its words are always there.
 */
export async function keepForWalk (t: GuestTrail): Promise<{ ok: boolean, photos: number, of: number }> {
  const srcs = t.treasures.flatMap(x => x.photo ? [treasurePhoto(x.photo.src)] : [])
  if (!('caches' in window) || !('serviceWorker' in navigator)) return { ok: false, photos: 0, of: srcs.length }
  try {
    // The worker must be there to answer when there's no signal
    const worker = await Promise.race([navigator.serviceWorker.ready, new Promise<null>(r => setTimeout(() => r(null), 8000))])
    if (!worker) return { ok: false, photos: 0, of: srcs.length }
    // The view's own code, then every build file this page has used
    await Promise.all([import('../components/TrailView.vue'), import('./trailRecorder'), import('../components/TrailClip.vue'), import('../../../memories/app/lib/memoriesQueue')])
    const files = [...new Set(performance.getEntriesByType('resource').map(e => e.name).filter(n => n.startsWith(`${location.origin}/_nuxt/`) && !n.includes('/_nuxt/builds/')))]
    const build = await caches.open('senchi-build')
    await Promise.all(files.map(async (f) => { if (!await build.match(f)) await build.add(f) }))
    const pages = await caches.open('senchi-trails')
    await pages.add(new Request(`/trail/${t.slug}`, { headers: { accept: 'text/html' } }))
  }
  catch {
    return { ok: false, photos: 0, of: srcs.length }
  }
  await Promise.all(srcs.map(s => new Promise((done) => {
    const i = new Image()
    i.onload = i.onerror = done
    i.src = s
  })))
  const have = await Promise.all(srcs.map(s => caches.match(s).then(r => !!r, () => false)))
  return { ok: true, photos: have.filter(Boolean).length, of: srcs.length }
}
