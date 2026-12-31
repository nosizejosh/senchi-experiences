export interface MapPin { lat: number, lng: number }
/**
 * Directions (#96, #1307): to the pin when there is one, so nobody is sent to
 * wherever Google finds the words; by name only for a place with no pin. This
 * is the address for any browser; `phoneMaps()` is the phone's own.
 */
export function mapsLink(place: string, pin?: MapPin | null): string {
  if (pin) return `https://www.google.com/maps/dir/?api=1&destination=${pin.lat},${pin.lng}`
  const q = /ghana/i.test(place) ? place : `${place}, Ghana`
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`
}

/**
 * The phone's own maps app at a pin: whichever the guest has chosen on
 * Android, Apple's on an iPhone. Null where there is no such app, or where a
 * page inside another app can't open one: `mapsLink()` works there.
 */
export function phoneMaps(pin: MapPin, name: string, agent: string): string | null {
  const at = `${pin.lat},${pin.lng}`
  if (/iPhone|iPad|iPod/.test(agent)) return `https://maps.apple.com/?daddr=${at}&q=${encodeURIComponent(name)}`
  // Parentheses hold the name in a geo: address, so it can't have its own
  if (/Android/.test(agent) && !/; wv\)|FBAN|FBAV|Instagram/.test(agent)) return `geo:${at}?q=${at}(${encodeURIComponent(name.replace(/[()]/g, ''))})`
  return null
}
