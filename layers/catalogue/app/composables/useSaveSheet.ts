/** Opens the one "Save to a list" sheet (SaveListSheet, in the guest layout) for an item (#229) */
import type { SavedKind } from '../../shared/utils/savedLists'

export function useSaveSheet() {
  const item = useState<{ kind: SavedKind, slug: string, name: string } | null>('save-sheet', () => null)
  return {
    item,
    open: (kind: SavedKind, slug: string, name: string) => { item.value = { kind, slug, name } },
    close: () => { item.value = null }
  }
}
