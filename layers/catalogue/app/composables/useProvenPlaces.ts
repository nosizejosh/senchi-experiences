import { asProven, type ProvenPlace } from '../lib/ghanaTowns'

/**
 * The places our scouts proved (#1306, D483), for `searchTowns()` to find
 * beside our towns. The whole list, the same for everyone, so asking for it
 * says nothing about this guest, and what they type is still sent nowhere.
 * Without signal the towns alone are found. `wanted`: false asks for nothing.
 */
export function useProvenPlaces(wanted: boolean): Ref<ProvenPlace[]> {
  const list = shallowRef<ProvenPlace[]>([])
  if (wanted) {
    onMounted(async () => {
      const r = await $fetch<{ places: Parameters<typeof asProven>[0] }>('/api/places/proven', { retry: 0, timeout: 8000 }).catch(() => null)
      if (r) list.value = asProven(r.places)
    })
  }
  return list
}
