/**
 * What the two phone apps keep on a phone, all of it gone when someone signs
 * out, from either app or the back office:
 *
 * - the host app (#66, D311): Today and waiting taps
 *   (layers/booking/app/utils/hostStore.ts), the kept page
 *   (public/host/sw.js) and this phone's notifications, whose address the
 *   push service then ends;
 * - scout mode (#1103, D443): prospects, what hasn't been sent and its photos
 *   (layers/field/app/utils/scoutStore.ts), and the kept page
 *   (public/scout/sw.js).
 */
const APPS = [{ scope: '/host/', caches: 'senchi-host-', database: 'senchi-host' }, { scope: '/scout/', caches: 'senchi-scout-', database: 'senchi-scout' }]

export async function clearHostPhone() {
  if (typeof window === 'undefined') return
  for (const app of APPS) {
    try {
      const reg = await navigator.serviceWorker?.getRegistration(app.scope)
      if (reg?.scope.endsWith(app.scope)) await (await reg.pushManager?.getSubscription())?.unsubscribe()
    }
    catch { /* no push here */ }
    try { for (const k of await caches.keys()) if (k.startsWith(app.caches)) await caches.delete(k) }
    catch { /* no caches here */ }
    await new Promise<void>((resolve) => {
      if (!('indexedDB' in window)) return resolve()
      const r = indexedDB.deleteDatabase(app.database)
      r.onsuccess = r.onerror = r.onblocked = () => resolve()
    })
  }
}
