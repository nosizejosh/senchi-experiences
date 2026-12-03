/**
 * The guest's saved lists (#229, D51), kept on this phone in localStorage
 * (the rules are in shared/utils/savedLists.ts). Shared across the page with
 * useState and across tabs with the storage event. Saving or unsaving a
 * product also tells POST /api/saves, which only counts it.
 */
import type { SavedKind, SavedState } from '../../shared/utils/savedLists'

const KEY = 'senchi:saved:v1'
let listening = false

function read(): SavedState {
  try {
    return readSaved(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  }
  catch {
    return emptySaved()
  }
}

export function useSaved() {
  const state = useState<SavedState>('saved-lists', emptySaved)
  const ready = useState('saved-ready', () => false)

  if (import.meta.client && !ready.value) {
    state.value = read()
    ready.value = true
  }
  if (import.meta.client && !listening) {
    listening = true
    window.addEventListener('storage', (e) => {
      if (e.key === KEY) state.value = read()
    })
  }

  function write(next: SavedState) {
    state.value = next
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    }
    catch { /* private mode or full: the list lasts for this visit */ }
  }

  function count(kind: SavedKind, slug: string, saved: boolean) {
    if (kind !== 'product' || !import.meta.client) return
    fetch('/api/saves', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ product: slug, saved }) }).catch(() => {})
  }

  return {
    state: readonly(state),
    ready: readonly(ready),
    total: computed(() => savedCount(state.value)),
    has: (kind: SavedKind, slug: string) => isSaved(state.value, kind, slug),
    listsWith: (kind: SavedKind, slug: string) => listsWith(state.value, kind, slug),
    lastList: computed(() => state.value.lists.find(l => l.id === state.value.last) ?? null),
    /** Save to the last-used list (or a new "My saves"); returns that list's id */
    save(kind: SavedKind, slug: string, listId?: string) {
      const wasSaved = isSaved(state.value, kind, slug)
      const r = addTo(state.value, kind, slug, listId)
      if (r.id) {
        write(r.state)
        if (!wasSaved) count(kind, slug, true)
      }
      return r.id
    },
    /** Take it out of one list, or every list */
    unsave(kind: SavedKind, slug: string, listId?: string) {
      const next = removeFrom(state.value, kind, slug, listId)
      write(next)
      if (!isSaved(next, kind, slug)) count(kind, slug, false)
    },
    createList(name: string) {
      const r = createList(state.value, name)
      if (r.id) write(r.state)
      return r.id
    },
    renameList: (id: string, name: string) => write(renameList(state.value, id, name)),
    deleteList: (id: string) => write(deleteList(state.value, id)),
    keepShared(shared: Parameters<typeof keepShared>[1]) {
      const r = keepShared(state.value, shared)
      if (r.id) write(r.state)
      return r.id
    },
    /** Put back exactly what was there (Undo) */
    restore: (prev: SavedState) => write(prev)
  }
}
