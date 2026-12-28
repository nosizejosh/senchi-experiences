/**
 * What the two phone apps keep on a phone, gone when someone signs out, from
 * either app or the back office:
 *
 * - the host app (#66, D311): Today and waiting taps
 *   (layers/booking/app/utils/hostStore.ts), the kept page
 *   (public/host/sw.js) and this phone's notifications, whose address the
 *   push service then ends;
 * - scout mode (#1103, D443): prospects (layers/field/app/utils/scoutStore.ts)
 *   and the kept page (public/scout/sw.js). **What a scout hasn't sent yet
 *   stays**, so nobody signing out elsewhere on that phone loses a day's work
 *   unseen: it is shown and sent only once that scout signs in again. Scout
 *   mode's own Sign out warns, and then clears that too.
 */
async function clearApp(app: 'host' | 'scout', keepDatabase = false) {
  const scope = `/${app}/`
  try {
    const reg = await navigator.serviceWorker?.getRegistration(scope)
    if (reg?.scope.endsWith(scope)) await (await reg.pushManager?.getSubscription())?.unsubscribe()
  }
  catch { /* no push here */ }
  try { for (const k of await caches.keys()) if (k.startsWith(`senchi-${app}-`)) await caches.delete(k) }
  catch { /* no caches here */ }
  if (keepDatabase || !('indexedDB' in window)) return
  await new Promise<void>((resolve) => {
    const r = indexedDB.deleteDatabase(`senchi-${app}`)
    r.onsuccess = r.onerror = r.onblocked = () => resolve()
  })
}

/** Clears what the server gave scout mode; answers whether something unsent is still there */
async function scoutUnsent(): Promise<boolean> {
  let none = false
  try {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('senchi-scout')
      // Never used here: nothing to keep, and none is made
      r.onupgradeneeded = () => { none = true; r.transaction!.abort() }
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    })
    try {
      const tx = db.transaction(['home', 'queue', 'stuck'], 'readwrite')
      tx.objectStore('home').clear()
      const [queue, stuck] = [tx.objectStore('queue').count(), tx.objectStore('stuck').count()]
      await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error) })
      return queue.result + stuck.result > 0
    }
    finally {
      db.close()
    }
  }
  // One that can't be read is left alone: it may hold a day's work
  catch { return !none }
}

export async function clearHostPhone() {
  if (typeof window === 'undefined') return
  await clearApp('host')
  await clearApp('scout', await scoutUnsent())
}

/** Scout mode's own Sign out, once the scout has said yes to losing what isn't sent */
export const clearScoutPhone = () => clearApp('scout')
