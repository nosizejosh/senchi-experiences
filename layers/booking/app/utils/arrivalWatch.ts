/**
 * Tell me when I arrive (#132, D206): the browser's own location, while the
 * page is open, compared with the meeting place on the phone. The position
 * is never sent anywhere: only "arrived" leaves the phone, as a check-in.
 * Loaded only when the guest turns the switch on (import() in LiveDay.vue;
 * tests/unit/guest/trip-companion.test.ts fails a static import).
 */
import { distanceMetres } from '../../shared/utils/liveDay'

export interface ArrivalWatch { stop: () => void }

export function watchArrival(
  place: { lat: number, lng: number },
  on: { near: () => void, distance: (metres: number) => void, refused: () => void },
  /** System → Reminders' distance, sent with the live view (#660) */
  nearMetres: number
): ArrivalWatch | null {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    on.refused()
    return null
  }
  let done = false
  const id = navigator.geolocation.watchPosition(
    (p) => {
      if (done) return
      const m = distanceMetres({ lat: p.coords.latitude, lng: p.coords.longitude }, place)
      on.distance(m)
      if (m <= nearMetres) {
        done = true
        navigator.geolocation.clearWatch(id)
        on.near()
      }
    },
    () => {
      done = true
      navigator.geolocation.clearWatch(id)
      on.refused()
    },
    { enableHighAccuracy: false, maximumAge: 60_000, timeout: 30_000 }
  )
  return { stop: () => { done = true; navigator.geolocation.clearWatch(id) } }
}
