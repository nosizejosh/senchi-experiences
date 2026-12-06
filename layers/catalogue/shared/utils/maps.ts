/** Directions to a place by name (#96): opens the phone's maps app, or Google Maps on a laptop */
export function mapsLink(place: string): string {
  const q = /ghana/i.test(place) ? place : `${place}, Ghana`
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`
}
