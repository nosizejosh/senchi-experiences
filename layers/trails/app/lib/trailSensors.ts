/**
 * The phone's camera, place and compass for the treasure trail (#128, D285).
 * Loaded with the view, and nothing here runs until the guest taps Allow
 * (tests/unit/trails/trail-privacy.test.ts). What they give stays in the
 * page: no picture, place or heading is sent or kept.
 */
import { aimFrom, compassMatch, ease, turn, type Aim, type Fix } from './trailView'

/** The back camera, without sound: a clip never records what people nearby say (D286) */
export async function openCamera (): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera')
  return await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } })
}
export const closeCamera = (s: MediaStream | null) => s?.getTracks().forEach(t => t.stop())

/**
 * Where the phone is, until stopped. Some phones say nothing while they stand
 * still, so it is also asked every 5 seconds: the water rule needs a fresh
 * place (STALE_MS). Only once it has answered, and never after a no: asking
 * again then could put the phone's question back up. `at` is when we heard it, by this phone's own clock.
 */
export function watchPlace (on: { fix: (f: Fix) => void, refused: () => void, lost: () => void }): () => void {
  if (!('geolocation' in navigator)) {
    on.refused()
    return () => {}
  }
  let done = false
  let allowed = false
  const heard = (p: GeolocationPosition) => {
    if (done) return
    allowed = true
    on.fix({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, speed: p.coords.speed, at: Date.now() })
  }
  // 1: the guest said no; anything else is no signal from the sky yet, and it keeps trying
  const failed = (e: GeolocationPositionError) => {
    if (done) return
    if (e.code === 1) allowed = false
    ;(e.code === 1 ? on.refused : on.lost)()
  }
  const how = { enableHighAccuracy: true, maximumAge: 1000, timeout: 15_000 }
  const id = navigator.geolocation.watchPosition(heard, failed, how)
  const again = setInterval(() => { if (allowed && document.visibilityState === 'visible') navigator.geolocation.getCurrentPosition(heard, failed, how) }, 5000)
  return () => {
    done = true
    clearInterval(again)
    navigator.geolocation.clearWatch(id)
  }
}

type AppleEvent = DeviceOrientationEvent & { webkitCompassHeading?: number }
type Askable = { requestPermission?: () => Promise<'granted' | 'denied'> }

/**
 * iPhones ask before giving the compass, and only straight from a tap: call
 * this first in the tap's own code, before waiting for anything else.
 */
export async function askMotion (): Promise<boolean> {
  const D = (globalThis as { DeviceOrientationEvent?: Askable }).DeviceOrientationEvent
  if (!D) return false
  if (!D.requestPermission) return true
  return await D.requestPermission().then(a => a === 'granted').catch(() => false)
}

/**
 * Where the camera points, eased. Android gives angles from north
 * (`deviceorientationabsolute`). An iPhone's angles start from wherever it
 * was, beside a compass reading of its top edge; compassMatch() ties the two
 * together, and the tie is kept once the phone is upright. A laptop gives neither: `on` is never called.
 */
export function watchAim (on: (a: Aim) => void): () => void {
  let heading: number | null = null
  let match: number | null = null
  const heard = (e: DeviceOrientationEvent) => {
    if (e.alpha == null || e.beta == null || e.gamma == null) return
    const aim = aimFrom(e.alpha, e.beta, e.gamma)
    const compass = (e as AppleEvent).webkitCompassHeading
    let north = aim.heading
    if (typeof compass === 'number' && compass >= 0) {
      const m = compassMatch(e.alpha, e.beta, compass)
      if (m != null) match = ease(match, m, 0.2)
      // Held upright from the start: no tie yet, so wait for the phone to dip
      if (match == null) return
      north = turn(aim.heading + match)
    }
    else if (!e.absolute) return
    heading = ease(heading, north, 0.3)
    on({ heading, pitch: aim.pitch })
  }
  const name = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation'
  window.addEventListener(name, heard as EventListener)
  return () => window.removeEventListener(name, heard as EventListener)
}
