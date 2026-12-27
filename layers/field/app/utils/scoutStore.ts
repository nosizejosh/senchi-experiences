/**
 * What scout mode keeps on the phone (#1103, D443), in IndexedDB
 * `senchi-scout`, as the host app does (D311): what the server last gave
 * (`home`), what is waiting to be sent, in the order it was done (`queue`),
 * photos waiting with it (`photos`), and what the server couldn't take and a
 * person must settle (`stuck`). A change here is a new version in
 * public/scout/sw.js too, which sends the queue with the app closed.
 */
import type { ProspectInput, ProspectView, ScoutArea } from '../../shared/utils/scouts'

export const SCOUT_DB = 'senchi-scout'
export interface ScoutHome { user: string, at: string, areas: ScoutArea[], prospects: ProspectView[], edgeMetres: number, duplicateMetres: number }
export type AddInput = ProspectInput & { id: string, foundAt: string }
/** One thing done on the phone. `id` is the queue's own; the prospect's is inside */
export interface QueuedAdd { id: string, slug: string, user: string, at: string, kind: 'add', add: AddInput }
export type Queued = QueuedAdd
/** Refused by the server, with what it said: kept until the scout changes it or takes it off */
export interface Stuck { id: string, slug: string, user: string, entry: Queued, said: string, reason: string, theirs?: string }

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(SCOUT_DB, 1)
    r.onupgradeneeded = () => {
      r.result.createObjectStore('home', { keyPath: 'slug' })
      r.result.createObjectStore('queue', { keyPath: 'id' })
      r.result.createObjectStore('photos', { keyPath: 'id' })
      r.result.createObjectStore('stuck', { keyPath: 'id' })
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
const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v))
const all = async <T>(store: string) => (await run([store], 'readonly', tx => tx.objectStore(store).getAll() as IDBRequest<T[]>)) ?? []

export interface KeptPhoto { id: string, prospect: string, blob: Blob }

export const scoutStore = {
  home: async (slug: string) => (await run(['home'], 'readonly', tx => tx.objectStore('home').get(slug) as IDBRequest<{ slug: string, home: ScoutHome } | undefined>))?.home ?? null,
  keepHome: (slug: string, home: ScoutHome) => run(['home'], 'readwrite', (tx) => { tx.objectStore('home').put({ slug, home: plain(home) }); return undefined }),
  dropHome: (slug: string) => run(['home'], 'readwrite', (tx) => { tx.objectStore('home').delete(slug); return undefined }),
  /** Oldest first: a prospect goes before the visit made to it */
  queue: async (slug: string) => (await all<Queued>('queue')).filter(q => q.slug === slug).sort((a, b) => a.at.localeCompare(b.at)),
  stuck: async (slug: string) => (await all<Stuck>('stuck')).filter(q => q.slug === slug),
  /** Kept with its photos in one step, so neither is there without the other */
  add: (entry: Queued, photos: KeptPhoto[] = []) => run(['queue', 'photos', 'stuck'], 'readwrite', (tx) => {
    tx.objectStore('queue').put(plain(entry))
    for (const p of photos) tx.objectStore('photos').put(p)
    tx.objectStore('stuck').delete(entry.id)
    return undefined
  }),
  sent: (id: string) => run(['queue'], 'readwrite', (tx) => { tx.objectStore('queue').delete(id); return undefined }),
  refused: (s: Stuck) => run(['queue', 'stuck'], 'readwrite', (tx) => {
    tx.objectStore('queue').delete(s.id)
    tx.objectStore('stuck').put(plain(s))
    return undefined
  }),
  takeOff: (id: string) => run(['queue', 'stuck'], 'readwrite', (tx) => { tx.objectStore('queue').delete(id); tx.objectStore('stuck').delete(id); return undefined }),
  photo: async (prospect: string) => (await all<KeptPhoto>('photos')).find(p => p.prospect === prospect) ?? null
}
