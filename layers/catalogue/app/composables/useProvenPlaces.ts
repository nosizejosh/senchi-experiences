import { asProven, type ProvenPlace } from '../lib/ghanaTowns'

/** Tell me, its chips and a sheet's field may each ask within a moment: once is enough */
const FRESH_MS = 60_000
/** The last list that came: a later ask that fails doesn't take it away */
let known: ProvenPlace[] = []
let last: { at: number, list: Promise<ProvenPlace[] | null> } | null = null
const ask = () => $fetch<{ places: Parameters<typeof asProven>[0] }>('/api/places/proven', { retry: 0, timeout: 8000 }).then(r => asProven(r.places)).catch(() => null)

/**
 * The places our scouts proved (#1306, #1321, D483), to find beside our towns
 * where a guest says where they start or where they are going. The whole list,
 * the same for everyone, so asking for it says nothing about this guest, and
 * what they type is still sent nowhere. Without signal the towns alone are
 * found. `wanted`: false asks for nothing.
 */
export function useProvenPlaces(wanted = true): Ref<ProvenPlace[]> {
  const list = shallowRef<ProvenPlace[]>([])
  if (wanted) {
    // Mounted: on the phone alone, so nothing is kept between two guests on the server
    onMounted(async () => {
      list.value = known
      if (!last || Date.now() - last.at > FRESH_MS) last = { at: Date.now(), list: ask() }
      const mine = last
      const got = await mine.list
      if (got) list.value = known = got
      else if (last === mine) last = null
    })
  }
  return list
}
