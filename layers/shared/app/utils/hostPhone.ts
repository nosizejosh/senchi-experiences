/**
 * What the host app keeps on a phone (#66, D286), all of it gone when someone
 * signs out, from the host app or the back office: Today and waiting taps
 * (layers/booking/app/utils/hostStore.ts), the kept page (public/host/sw.js)
 * and this phone's notifications, whose address the push service then ends.
 */
export async function clearHostPhone() {
  if (typeof window === 'undefined') return
  try {
    const reg = await navigator.serviceWorker?.getRegistration('/host/')
    if (reg?.scope.endsWith('/host/')) await (await reg.pushManager?.getSubscription())?.unsubscribe()
  }
  catch { /* no push here */ }
  try { for (const k of await caches.keys()) if (k.startsWith('senchi-host-')) await caches.delete(k) }
  catch { /* no caches here */ }
  await new Promise<void>((resolve) => {
    if (!('indexedDB' in window)) return resolve()
    const r = indexedDB.deleteDatabase('senchi-host')
    r.onsuccess = r.onerror = r.onblocked = () => resolve()
  })
}
