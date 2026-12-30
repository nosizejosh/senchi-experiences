import { startToSend, type NearFrom } from '../../shared/utils/nearYou'
import type { PlacesNow, RoadTime } from '../../shared/utils/places'

/**
 * Minutes by the real road from a place, by product slug (#1270, D467, D470):
 * where the guest starts, or where they are going. Empty, and nothing asked,
 * unless a map company is chosen in System → Planner **and** the guest chose
 * the place by name: where Near me or the map put them never leaves the phone
 * (D382), so those keep our own estimate. So does everything until the answer
 * comes, and when there is none. Kept for the visit by place, so both doors
 * ask once.
 */
export function useRoadTimes(place: Ref<NearFrom | null>, slugs: () => string[], places: () => PlacesNow) {
  const times = useState<Record<string, Record<string, number>>>('road-times', () => ({}))
  const key = (f: NearFrom) => `${f.lat},${f.lng}`
  watch([place, () => slugs().join()], async () => {
    const start = startToSend(place.value)
    if (!import.meta.client || !place.value || !start || !places().on) return
    const at = key(place.value)
    const to = slugs().filter(s => times.value[at]?.[s] == null).slice(0, 100)
    if (!to.length) return
    const r = await $fetch<{ roads: Record<string, RoadTime> }>('/api/places', { method: 'POST', body: { do: 'roads', from: start, to, told: places().company }, retry: 0, timeout: 8000 }).catch(() => null)
    if (r) times.value = { ...times.value, [at]: { ...times.value[at], ...Object.fromEntries(Object.entries(r.roads).map(([slug, t]) => [slug, t.minutes])) } }
  }, { immediate: true })
  return computed<Record<string, number>>(() => place.value && !place.value.found ? times.value[key(place.value)] ?? {} : {})
}
