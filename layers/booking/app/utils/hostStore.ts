/**
 * What the host app keeps on the phone (#66, D286), in IndexedDB
 * `senchi-host`: the last Today the server gave for each host, the taps
 * waiting to be sent, and taps the server said came too late. The worker
 * (public/host/sw.js) reads the same stores to send taps with the app
 * closed, so a change here is a new version there too.
 */
import type { HostDay, QueuedTap } from '../../shared/utils/inStay'

export const HOST_DB = 'senchi-host'
export interface StoredTap { id: string, slug: string, user: string, tap: QueuedTap }

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(HOST_DB, 1)
    r.onupgradeneeded = () => {
      r.result.createObjectStore('day', { keyPath: 'slug' })
      r.result.createObjectStore('taps', { keyPath: 'id' })
      r.result.createObjectStore('missed', { keyPath: 'id' })
    }
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

async function run<T>(stores: string[], mode: IDBTransactionMode, work: (tx: IDBTransaction) => IDBRequest<T> | undefined): Promise<T | undefined> {
  const db = await open()
  try {
    const tx = db.transaction(stores, mode)
    const req = work(tx)
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
    return req?.result
  }
  finally {
    db.close()
  }
}

export const hostStore = {
  day: async (slug: string) => (await run(['day'], 'readonly', tx => tx.objectStore('day').get(slug) as IDBRequest<{ slug: string, day: HostDay } | undefined>))?.day ?? null,
  keepDay: (slug: string, day: HostDay) => run(['day'], 'readwrite', (tx) => { tx.objectStore('day').put({ slug, day: JSON.parse(JSON.stringify(day)) }); return undefined }),
  dropDay: (slug: string) => run(['day'], 'readwrite', (tx) => { tx.objectStore('day').delete(slug); return undefined }),
  taps: async (slug: string) => ((await run(['taps'], 'readonly', tx => tx.objectStore('taps').getAll() as IDBRequest<StoredTap[]>)) ?? []).filter(t => t.slug === slug).sort((a, b) => a.tap.at.localeCompare(b.tap.at)),
  addTap: (t: StoredTap) => run(['taps'], 'readwrite', (tx) => { tx.objectStore('taps').put(JSON.parse(JSON.stringify(t))); return undefined }),
  settle: (ids: string[], late: StoredTap[]) => run(['taps', 'missed'], 'readwrite', (tx) => {
    for (const id of ids) tx.objectStore('taps').delete(id)
    for (const t of late) tx.objectStore('missed').put(JSON.parse(JSON.stringify(t)))
    return undefined
  }),
  missed: async (slug: string) => ((await run(['missed'], 'readonly', tx => tx.objectStore('missed').getAll() as IDBRequest<StoredTap[]>)) ?? []).filter(t => t.slug === slug),
  clearMissed: () => run(['missed'], 'readwrite', (tx) => { tx.objectStore('missed').clear(); return undefined })
}

/** Everything goes when someone signs out, from the host app or the back office */
export const clearHostPhone = () => new Promise<void>((resolve) => {
  if (typeof indexedDB === 'undefined') return resolve()
  const r = indexedDB.deleteDatabase(HOST_DB)
  r.onsuccess = r.onerror = r.onblocked = () => resolve()
})
