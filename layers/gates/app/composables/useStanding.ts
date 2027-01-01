import type { GatePoint } from '../../shared/utils/gate'

/**
 * Where the phone is, for whoever stands at a gate (#1307). It listens for a
 * few seconds and keeps the surest answer, since a phone's first is often its
 * worst. Asked for only on a tap; needs no signal. `off`: this phone isn't
 * sharing where it is.
 */
export interface Standing extends GatePoint { within: number }
export function useStanding(o: { /** Sure enough to stop listening, in metres */ sure: () => number }) {
  const spot = ref<Standing | null>(null)
  const finding = ref(false)
  const trouble = ref<'off' | 'lost' | null>(null)
  let watchId: number | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  function stop() {
    if (watchId != null) navigator.geolocation.clearWatch(watchId)
    watchId = null
    clearTimeout(timer)
    finding.value = false
  }
  /** `again`: leave the last answer and start over */
  function find(again = false) {
    if (finding.value) return
    if (!('geolocation' in navigator)) { trouble.value = 'off'; return }
    if (again) spot.value = null
    trouble.value = null
    finding.value = true
    watchId = navigator.geolocation.watchPosition((p) => {
      const within = Math.round(p.coords.accuracy)
      if (!spot.value || within <= spot.value.within) spot.value = { lat: p.coords.latitude, lng: p.coords.longitude, within }
      // Well inside what is asked: no need to keep them waiting
      if (within <= Math.min(10, o.sure())) stop()
    }, (e) => {
      if (spot.value) return stop()
      stop()
      trouble.value = e.code === e.PERMISSION_DENIED ? 'off' : 'lost'
    }, { enableHighAccuracy: true, timeout: 25_000, maximumAge: 0 })
    timer = setTimeout(() => {
      stop()
      if (!spot.value) trouble.value = 'lost'
    }, 12_000)
  }
  onBeforeUnmount(stop)
  return { spot, finding, trouble, find, stop }
}
