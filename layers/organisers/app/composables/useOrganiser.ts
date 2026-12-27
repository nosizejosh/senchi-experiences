/**
 * Tour organisers on a phone (#892): what their pages share. The planner's part
 * is in the groups layer's useGroup.ts, so nothing here is downloaded with the planner.
 */
import type { OpenTripView } from '../../server/utils/openTrips'

export type { OpenTripView }

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`)
export const tripDayShort = (iso: string) => formatDate(utc(iso), { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'UTC' })
/** Where three facts share a phone's width */
export const tripDayStub = (iso: string) => formatDate(utc(iso), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
export const tripDayLong = (iso: string) => formatDate(utc(iso), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
export const tripDayParts = (iso: string) => ({ day: formatDate(utc(iso), { weekday: 'short', timeZone: 'UTC' }), date: utc(iso).getUTCDate(), month: formatDate(utc(iso), { month: 'long', timeZone: 'UTC' }) })
export const placesLeftWords = (n: number) => n === 1 ? '1 place left' : `${n} places left`
/** The price a person, as far as it is known */
export function openPriceWords(p: { perPersonPesewas: number | null, toConfirm: string[], hostPrices?: boolean }): string {
  if (p.perPersonPesewas == null) return 'Price to confirm'
  return `${p.hostPrices && !p.toConfirm.length ? 'About ' : ''}${formatCedis(p.perPersonPesewas)} a person${p.toConfirm.length ? ' so far' : ''}`
}
