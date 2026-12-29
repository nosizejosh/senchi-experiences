/**
 * Settings kept for a moment in each process, so a guest's page doesn't read
 * the database for every one (D268), and dropped by a save here. A read that
 * began before the save can finish after it with the old value: `drop()`
 * raises a count, and what a read brings back under an older one is given to
 * whoever asked and not kept (#1005), as the guest pages do (#906).
 */
export function settingStore<T>(keepMs: number) {
  const kept = new Map<string, { at: number, value: T }>()
  let drops = 0
  return {
    /** The value kept, else read now; `fresh`: always read. Each caller gets its own copy */
    async get(key: string, read: () => Promise<T>, fresh = false): Promise<T> {
      const hit = kept.get(key)
      if (!fresh && hit && Date.now() - hit.at < keepMs) return structuredClone(hit.value)
      const began = drops
      const value = await read()
      if (began === drops) kept.set(key, { at: Date.now(), value })
      return structuredClone(value)
    },
    /** After a save: what is kept goes, every key or those `which` names, and no read already under way is kept */
    drop(which: (key: string) => boolean = () => true) {
      drops++
      for (const k of [...kept.keys()]) if (which(k)) kept.delete(k)
    }
  }
}
