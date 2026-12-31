import { setProven } from '../lib/ghanaTowns'

/**
 * The places our scouts proved (#1306, D481), for `searchTowns()` to find
 * beside our towns. The whole list, the same for everyone, so asking for it
 * says nothing about this guest, and what they type is still sent nowhere.
 * Counts up when it is here, so a search already typed looks again; without
 * signal the towns alone are found.
 */
export function useProvenPlaces() {
  const listed = ref(0)
  onMounted(async () => {
    const list = await $fetch<{ places: Parameters<typeof setProven>[0] }>('/api/places/proven', { retry: 0, timeout: 8000 }).catch(() => null)
    if (!list) return
    setProven(list.places)
    listed.value++
  })
  return listed
}
