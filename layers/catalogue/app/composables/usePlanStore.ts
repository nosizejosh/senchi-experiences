/**
 * The guest's plan, saved on the phone (#111, D40): IndexedDB, one record
 * per occasion, so a plan survives a reload, a closed tab or no signal.
 * Only what the guest chose (date, group size, stops, nights, wishes, spend and feel); never prices, which
 * always come fresh from the quote engine, and never contact details.
 * Falls back to memory where IndexedDB isn't available (private modes).
 */
export interface SavedPlan {
  theme: string
  /** An own day's name, from the chat start (#111): "Kojo's 30th" */
  name?: string
  date: string
  guests: number
  /** The guest's own day in order, with any time they chose; absent = the occasion's own stops */
  stops?: Array<{ product: string, label: string, at?: string, /** day of a trip with nights (#201) */ day?: number, /** guests in this stay when units are put together (#207) */ guests?: number, /** a stay I picked (#207) */ auto?: boolean }>
  /** Nights at the stay, when the plan has one (#173) */
  nights?: number
  /** What the guest asked for that I can't book yet, kept for their host (#175) */
  wishes?: Array<{ at: string, text: string }>
  /** What matters for the stay (#207) */
  spend?: 'light' | 'middle' | 'treat'
  feel?: 'quiet' | 'lively'
  savedAt: string
}

const DB = 'senchi-planner'
const STORE = 'plans'
const memory = new Map<string, SavedPlan>()
const decks = new Map<string, unknown>()

function open(): Promise<IDBDatabase | null> {
  if (!import.meta.client || !('indexedDB' in window)) return Promise.resolve(null)
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1)
      req.onupgradeneeded = () => req.result.createObjectStore(STORE)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    }
    catch {
      resolve(null)
    }
  })
}

/**
 * Ask the browser once to keep this site's storage (#96): Safari can clear a
 * site's data after weeks unused unless the app is on the home screen. The
 * browser decides quietly (no prompt in Chrome or Safari); a no changes nothing.
 */
let askedToKeep = false
function keep() {
  if (askedToKeep || !import.meta.client) return
  askedToKeep = true
  navigator.storage?.persisted?.().then(p => (p ? true : navigator.storage.persist?.())).catch(() => {})
}

export function usePlanStore() {
  async function load(theme: string): Promise<SavedPlan | null> {
    const db = await open()
    if (!db) return memory.get(theme) ?? null
    return new Promise((resolve) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(theme)
      req.onsuccess = () => resolve((req.result as SavedPlan | undefined) ?? null)
      req.onerror = () => resolve(null)
    })
  }
  async function save(plan: Omit<SavedPlan, 'savedAt'>): Promise<void> {
    // A plain copy: IndexedDB can't store Vue's reactive proxies
    const record: SavedPlan = JSON.parse(JSON.stringify({ ...plan, savedAt: new Date().toISOString() }))
    memory.set(plan.theme, record)
    const db = await open()
    if (!db) return
    keep()
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(record, plan.theme)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    })
  }
  /** Keep or skip (#111): what was kept and skipped on an occasion's deck, under its own key */
  async function loadDeck(theme: string): Promise<{ kept?: unknown, skipped?: unknown } | null> {
    const key = `deck:${theme}`
    const db = await open()
    if (!db) return (decks.get(key) as { kept?: unknown, skipped?: unknown } | undefined) ?? null
    return new Promise((resolve) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(key)
      req.onsuccess = () => resolve((req.result as { kept?: unknown, skipped?: unknown } | undefined) ?? null)
      req.onerror = () => resolve(null)
    })
  }
  async function saveDeck(theme: string, state: { kept: string[], skipped: string[] }): Promise<void> {
    const key = `deck:${theme}`
    const record = { kept: [...state.kept], skipped: [...state.skipped], savedAt: new Date().toISOString() }
    decks.set(key, record)
    const db = await open()
    if (!db) return
    keep()
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(record, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    })
  }
  return { load, save, loadDeck, saveDeck }
}
