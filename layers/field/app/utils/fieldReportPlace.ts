import type { Pin } from '../../shared/utils/scouts'

/** Where the phone is, asked once and only from a tap (#1108): at check-in, or when the scout shares it in a report. Null when it can't say in time, or isn't allowed to: nothing waits for it */
export const whereAmI = (withinMs = 15_000) => new Promise<Pin | null>((resolve) => {
  if (!('geolocation' in navigator)) return resolve(null)
  // The browser's own limit starts only once the person has answered it
  const late = setTimeout(() => resolve(null), withinMs * 2)
  const done = (p: Pin | null) => { clearTimeout(late); resolve(p) }
  navigator.geolocation.getCurrentPosition(p => done({ lat: p.coords.latitude, lng: p.coords.longitude }), () => done(null), { enableHighAccuracy: true, timeout: withinMs, maximumAge: 0 })
})
