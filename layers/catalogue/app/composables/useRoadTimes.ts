import { roadStart, type NearFrom } from '../../shared/utils/nearYou'
import type { PlacesNow, RoadTime } from '../../shared/utils/places'

/**
 * Minutes by the real road from the guest's start, by product slug (#1270,
 * D467). Empty, and nothing asked, unless a map company is chosen in System →
 * Planner. From where Near me or the map put them only when the sheet named
 * that company as they tapped (`roadStart()`, D468). Everything keeps our own
 * estimate until the answer comes, and when there is none. Kept for the visit
 * by start, so both doors ask once. **Never for where they are going** (To):
 * that stays on the phone until Josh says otherwise (D470).
 */
export function useRoadTimes(from: Ref<NearFrom | null>, slugs: () => string[], places: () => PlacesNow) {
  const times = useState<Record<string, Record<string, number>>>('road-times', () => ({}))
  const key = (f: NearFrom) => `${f.lat},${f.lng}`
  watch([from, () => slugs().join()], async () => {
    const start = roadStart(from.value, places().company)
    if (!import.meta.client || !from.value || !start || !places().on) return
    const at = key(from.value)
    const to = slugs().filter(s => times.value[at]?.[s] == null).slice(0, 100)
    if (!to.length) return
    const r = await $fetch<{ roads: Record<string, RoadTime> }>('/api/places', { method: 'POST', body: { do: 'roads', from: start, to, told: places().company }, retry: 0, timeout: 8000 }).catch(() => null)
    if (r) times.value = { ...times.value, [at]: { ...times.value[at], ...Object.fromEntries(Object.entries(r.roads).map(([slug, t]) => [slug, t.minutes])) } }
  }, { immediate: true })
  return computed<Record<string, number>>(() => from.value && roadStart(from.value, places().company) ? times.value[key(from.value)] ?? {} : {})
}
