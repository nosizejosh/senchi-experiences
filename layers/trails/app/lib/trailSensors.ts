/**
 * The phone's camera, place and compass for the treasure trail (#128, D285).
 * Loaded with the view, and nothing here runs until the guest taps Allow
 * (tests/unit/trails/trail-privacy.test.ts). What they give stays in the
 * page: no picture, place or heading is sent or kept.
 */
import { aimFrom, ease, off, turn, type Aim, type Fix } from './trailView'

/** The back camera, without sound: a clip never records what people nearby say (D286) */
export async function openCamera (): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera')
  return await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } })
}
export const closeCamera = (s: MediaStream | null) => s?.getTracks().forEach(t => t.stop())

export function watchPlace (on: { fix: (f: Fix) => void, refused: () => void, lost: () => void }): () => void {
  if (!('geolocation' in navigator)) {
    on.refused()
    return () => {}
  }
  const id = navigator.geolocation.watchPosition(
    p => on.fix({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, speed: p.coords.speed, at: p.timestamp }),
    // 1: the guest said no; anything else is no signal from the sky yet, and it keeps trying
    e => e.code === 1 ? on.refused() : on.lost(),
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 20_000 }
  )
  return () => navigator.geolocation.clearWatch(id)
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
 * was, beside a compass reading of its top edge; the two are matched while
 * the phone is held low, where the top edge and the camera agree, and that
 * match is kept as it comes up. A laptop gives neither: `on` is never called.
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
      if (match == null || (e.beta > 10 && e.beta < 70)) match = ease(match, off(aim.heading, compass), 0.2)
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
