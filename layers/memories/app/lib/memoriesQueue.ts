/**
 * Items waiting on the phone for a signal (#133, D209): the photo already
 * made smaller and its small copy, kept in IndexedDB (localStorage can't
 * hold them) and sent one at a time when the signal returns, for up to 3
 * days, then dropped. Each keeps its own id, so a send that reached the
 * server but lost its answer is not added twice (the server answers the same
 * item). Loaded only when something is added or is waiting.
 */
import { QUEUE_MAX_DAYS } from '../../shared/utils/memories'

export interface Waiting {
  id: string
  code: string
  file: Blob
  small: Blob | null
  takenAt: string | null
  seconds: number | null
  width: number | null
  height: number | null
  queuedAt: number
}

const DB = 'senchi-memories'
const STORE = 'waiting'
const COUNT_KEY = (code: string) => `senchi:memq:${code}`

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => {
      const s = r.result.createObjectStore(STORE, { keyPath: 'id' })
      s.createIndex('code', 'code')
    }
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}
function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(db => new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode)
    const req = run(t.objectStore(STORE))
    t.oncomplete = () => {
      db.close()
      resolve(req.result)
    }
    t.onerror = () => {
      db.close()
      reject(t.error)
    }
  }))
}

/** A hint the page reads without opening IndexedDB: how many are waiting for this album */
export function waitingHint(code: string): number {
  try {
    return Number(localStorage.getItem(COUNT_KEY(code)) || 0)
  }
  catch {
    return 0
  }
}
async function hint(code: string) {
  const n = (await list(code)).length
  try {
    if (n) localStorage.setItem(COUNT_KEY(code), String(n))
    else localStorage.removeItem(COUNT_KEY(code))
  }
  catch { /* no storage: the page checks IndexedDB when it opens anyway */ }
  return n
}

export async function list(code: string): Promise<Waiting[]> {
  const all = await tx<Waiting[]>('readonly', s => s.index('code').getAll(code))
  return all.sort((a, b) => a.queuedAt - b.queuedAt)
}
export async function put(w: Waiting) {
  await tx('readwrite', s => s.put(w))
  await hint(w.code)
}
export async function drop(code: string, id: string) {
  await tx('readwrite', s => s.delete(id))
  await hint(code)
}

/** Items older than 3 days are dropped (D209); answers how many */
export async function dropOld(code: string, now = Date.now()): Promise<number> {
  const old = (await list(code)).filter(w => now - w.queuedAt > QUEUE_MAX_DAYS * 86_400_000)
  for (const w of old) await tx('readwrite', s => s.delete(w.id))
  await hint(code)
  return old.length
}

export type SendOutcome = { sent: number, refused: { id: string, why: string }[], waiting: number }

/**
 * Sends what is waiting, oldest first, one at a time. A refusal (the server
 * said no: too long, wrong type, the album is full) drops that item and
 * says why; no signal stops and keeps the rest for later.
 */
export async function flush(code: string, headers: () => Record<string, string>, onEach?: (done: number, of: number) => void): Promise<SendOutcome> {
  const items = await list(code)
  let sent = 0
  const refused: { id: string, why: string }[] = []
  for (const [i, w] of items.entries()) {
    const form = new FormData()
    form.append('clientId', w.id)
    form.append('file', w.file, 'item')
    if (w.small) form.append('small', w.small, 'small')
    if (w.takenAt) form.append('takenAt', w.takenAt)
    if (w.seconds != null) form.append('seconds', String(w.seconds))
    if (w.width) form.append('width', String(w.width))
    if (w.height) form.append('height', String(w.height))
    let res: Response
    try {
      res = await fetch(`/api/memories/${code}/items`, { method: 'POST', headers: headers(), body: form })
    }
    catch {
      break // no signal: the rest wait
    }
    if (res.ok) {
      sent++
      await drop(code, w.id)
    }
    else if (res.status >= 500 || res.status === 429 || res.status === 401) {
      break // try again later, keep it
    }
    else {
      const why = await res.json().then((j: { statusMessage?: string, message?: string }) => j.statusMessage || j.message || '').catch(() => '')
      refused.push({ id: w.id, why: why || 'It couldn\'t be added' })
      await drop(code, w.id)
    }
    onEach?.(i + 1, items.length)
  }
  return { sent, refused, waiting: await hint(code) }
}
