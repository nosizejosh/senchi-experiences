/**
 * Tour organisers on a phone (#892): what the pages share. An approved
 * organiser's phone keeps how many people they may plan for, so the planner
 * offers it (D418). It opens nothing: the server decides who organises what.
 */
import type { OpenTripView } from '../../server/utils/openTrips'

export type { OpenTripView }

export function readOrganiserMax(): number {
  try {
    const n = Number(localStorage.getItem(ORGANISER_FLAG))
    return Number.isInteger(n) && n > 0 ? Math.min(n, 200) : 0
  }
  catch {
    return 0
  }
}
export function keepOrganiserMax(max: number | null) {
  try {
    if (max) localStorage.setItem(ORGANISER_FLAG, String(max))
    else localStorage.removeItem(ORGANISER_FLAG)
  }
  catch { /* storage off: the planner keeps the occasion's own largest group */ }
}

/**
 * The largest group the planner offers (D418): the occasion's own, more on an
 * approved organiser's phone, and never less than a shared plan already has,
 * so opening one never shrinks it.
 */
export function useLargestGroup(own: MaybeRefOrGetter<number>) {
  const more = ref(0)
  onMounted(() => { more.value = Math.max(more.value, readOrganiserMax()) })
  return {
    largest: computed(() => Math.min(Math.max(toValue(own), more.value), 200)),
    /** A shared plan's own size, before it is put on the page */
    make: (guests: number) => { more.value = Math.max(more.value, guests) }
  }
}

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
