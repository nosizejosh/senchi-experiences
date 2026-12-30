import { roadStart, type NearFrom } from '../../shared/utils/nearYou'
import type { PlacesNow, RoadTime } from '../../shared/utils/places'

/**
 * Minutes by the real road from the guest's start, by product slug (#1270,
 * D467). Empty, and nothing asked, unless a map company is chosen in System →
 * Planner. From where Near me or the map put them only when the sheet named
 * that company as they tapped (`roadStart()`, D468). Everything keeps our own
 * estimate until the answer comes, and when there is none.
 */
export function useRoadTimes(from: Ref<NearFrom | null>, slugs: () => string[], places: () => PlacesNow) {
  const times = useState<{ from: string, minutes: Record<string, number> } | null>('road-times', () => null)
  const key = (f: NearFrom) => `${f.lat},${f.lng}`
  watch(from, async (f) => {
    const start = roadStart(f, places().company)
    if (!import.meta.client || !f || !start || !places().on || times.value?.from === key(f)) return
    const to = slugs().slice(0, 100)
    if (!to.length) return
    const r = await $fetch<{ roads: Record<string, RoadTime> }>('/api/places', { method: 'POST', body: { do: 'roads', from: start, to, told: places().company }, retry: 0, timeout: 8000 }).catch(() => null)
    // They may have chosen another place meanwhile
    if (r && from.value && key(from.value) === key(f)) times.value = { from: key(f), minutes: Object.fromEntries(Object.entries(r.roads).map(([slug, t]) => [slug, t.minutes])) }
  }, { immediate: true })
  return computed<Record<string, number>>(() => from.value && roadStart(from.value, places().company) && times.value?.from === key(from.value) ? times.value.minutes : {})
}
