/**
 * What scout mode keeps on the phone (#1103, D443), in IndexedDB
 * `senchi-scout`, as the host app does (D311): what the server last gave
 * (`home`), what is waiting to be sent, in the order it was done (`queue`),
 * pictures waiting with it (`photos`), and what the server couldn't take and
 * a person must settle (`stuck`). A change here is a new version in
 * public/scout/sw.js too, which sends the queue with the app closed.
 */
import type { PackRules } from '../../shared/utils/packRules'
import type { Queued, Stuck, Undone } from '../../shared/utils/phoneQueue'
import type { ProspectView, ScoutArea, ScoutCategory } from '../../shared/utils/scouts'

export const SCOUT_DB = 'senchi-scout'
export interface ScoutHome { user: string, at: string, areas: ScoutArea[], prospects: ProspectView[], edgeMetres: number, duplicateMetres: number, pack: PackRules, /** Missing on a phone that hasn't been online since they became data (#1109) */ categories?: ScoutCategory[] }
export interface KeptPhoto { id: string, prospect: string, blob: Blob }

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(SCOUT_DB, 1)
    r.onupgradeneeded = () => {
      r.result.createObjectStore('home', { keyPath: 'slug' })
      r.result.createObjectStore('queue', { keyPath: 'seq', autoIncrement: true })
      r.result.createObjectStore('photos', { keyPath: 'id' })
      r.result.createObjectStore('stuck', { keyPath: 'seq' })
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
const write = (stores: string[], work: (tx: IDBTransaction) => void) => run(stores, 'readwrite', (tx) => { work(tx); return undefined })
const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v))
const all = async <T>(store: string) => (await run([store], 'readonly', tx => tx.objectStore(store).getAll() as IDBRequest<T[]>)) ?? []

export const scoutStore = {
  home: async (slug: string) => (await run(['home'], 'readonly', tx => tx.objectStore('home').get(slug) as IDBRequest<{ slug: string, home: ScoutHome } | undefined>))?.home ?? null,
  keepHome: (slug: string, home: ScoutHome) => write(['home'], tx => tx.objectStore('home').put({ slug, home: plain(home) })),
  dropHome: (slug: string) => write(['home'], tx => tx.objectStore('home').delete(slug)),
  /** In the order it was done, whoever did it: one phone can be used by two scouts */
  queue: async (slug: string) => (await all<Queued>('queue')).filter(q => q.slug === slug),
  stuck: async (slug: string) => (await all<Stuck>('stuck')).filter(q => q.slug === slug),
  /** Kept together with its pictures or not at all */
  add: (entries: Undone[], photos: KeptPhoto[] = []) => write(['queue', 'photos'], (tx) => {
    for (const p of photos) tx.objectStore('photos').put(p)
    for (const e of entries) tx.objectStore('queue').add(plain(e))
  }),
  /**
   * Sent, or not wanted any more: its picture goes with it. What the server
   * answered takes its place in the list in the same step, so a signal lost
   * right after never makes the phone forget what was sent
   */
  done: (e: Queued, now?: ProspectView) => write(['queue', 'photos', 'home'], (tx) => {
    tx.objectStore('queue').delete(e.seq)
    if (e.kind === 'photo') tx.objectStore('photos').delete(e.send.photo.id)
    if (!now) return
    const store = tx.objectStore('home')
    const r = store.get(e.slug) as IDBRequest<{ slug: string, home: ScoutHome } | undefined>
    r.onsuccess = () => {
      const kept = r.result
      if (kept?.home.user === e.user) store.put({ ...kept, home: { ...kept.home, prospects: [now, ...kept.home.prospects.filter(p => p.id !== now.id)] } })
    }
  }),
  refused: (s: Stuck) => write(['queue', 'stuck'], (tx) => {
    tx.objectStore('queue').delete(s.seq)
    tx.objectStore('stuck').put(plain(s))
  }),
  /** Sent again, as it is now, in its own place in the order */
  again: (e: Queued) => write(['queue', 'stuck'], (tx) => {
    tx.objectStore('stuck').delete(e.seq)
    tx.objectStore('queue').put(plain(e))
  }),
  /** Taken off the phone. One that was never added takes everything done to it along */
  takeOff: async (s: Stuck) => {
    const also = s.entry.kind === 'add' ? (await all<Queued>('queue')).filter(q => q.prospect === s.entry.prospect) : []
    await write(['queue', 'stuck', 'photos'], (tx) => {
      tx.objectStore('stuck').delete(s.seq)
      for (const e of [s.entry, ...also]) {
        tx.objectStore('queue').delete(e.seq)
        if (e.kind === 'photo') tx.objectStore('photos').delete(e.send.photo.id)
      }
    })
  },
  /** Still waiting: not taken off, nor sent by the worker, since the list was read */
  waits: async (seq: number) => (await run(['queue'], 'readonly', tx => tx.objectStore('queue').count(seq))) === 1,
  photo: async (id: string) => (await run(['photos'], 'readonly', tx => tx.objectStore('photos').get(id) as IDBRequest<KeptPhoto | undefined>))?.blob ?? null
}
