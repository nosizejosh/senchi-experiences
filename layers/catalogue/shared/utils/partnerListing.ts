/**
 * A partner's own listing (#138, D292): what a guide, cook or maker writes
 * about one experience, what is missing before the host can read it, and
 * what each state means. Pure; the server checks the same things the page
 * does. Accepting one writes the host's product (partnerListings.ts); it is
 * published only through the usual checks.
 */
import type { ListingDetails } from '../../../../server/database/schema/catalogue'
import { durationWords } from './intlFormat'
import { formatCedis } from './money'
import { PHOTO_ALT_MIN } from './listingPhoto'
import { whenItRuns } from './scheduleRules'

export type { ListingDetails }
export type ListingStatus = 'draft' | 'submitted' | 'changes' | 'accepted' | 'declined'
export type ListingKind = 'new' | 'change'

export const LISTING_KINDS = { experience: 'Experience', meal: 'Meal', add_on: 'Extra' } as const
export const LISTING_BASES = { per_person: 'Per person', group: 'Per group' } as const
export const LISTING_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

/** The longest answers a listing takes; a product's own limits (products/[id].patch.ts) */
export const LISTING_LIMITS = { name: 100, description: 1200, meetingPoint: 200, lines: 20, line: 160, minutes: 60 * 24 * 14, guests: 500, noticeHours: 24 * 60, places: 500, times: 12 } as const
/** Fewer characters than this say too little for a guest to choose it */
export const LISTING_DESCRIPTION_MIN = 40
/** Listings one partner may have open (not accepted) at once: room to work, and no way to flood a host */
export const LISTINGS_OPEN_MAX = 20

export const EMPTY_LISTING: ListingDetails = {
  name: '', description: '', kind: 'experience', priceBasis: 'per_person', pricePesewas: null, included: [], excluded: [], meetingPoint: '',
  durationMinutes: null, minGuests: 1, maxGuests: null, noticeHours: 24, outdoors: false, days: [], times: [], places: null, photos: []
}

/** Times one partner may send to its hosts in an hour: each emails every owner and admin there */
export const LISTING_SENDS_AN_HOUR = 10

/** The partner may write and send it only in these states */
export const canEditListing = (s: ListingStatus) => s === 'draft' || s === 'changes'

/** What is still missing, one line per answer, in the form's order; empty when it can be sent */
export function listingProblems(d: ListingDetails, kind: ListingKind): { field: keyof ListingDetails, message: string }[] {
  const out: { field: keyof ListingDetails, message: string }[] = []
  const need = (field: keyof ListingDetails, ok: unknown, message: string) => {
    if (!ok) out.push({ field, message })
  }
  need('name', d.name.trim().length >= 3, 'Give it a name.')
  need('description', d.description.trim().length >= LISTING_DESCRIPTION_MIN, `Say what guests do, in at least ${LISTING_DESCRIPTION_MIN} characters.`)
  need('meetingPoint', d.meetingPoint.trim().length >= 3, 'Say where guests meet you.')
  need('durationMinutes', d.durationMinutes, 'Say how long it takes.')
  need('pricePesewas', d.pricePesewas, 'Give your price.')
  need('maxGuests', d.maxGuests, 'Say the most guests you take at once.')
  if (d.maxGuests) need('maxGuests', d.maxGuests >= d.minGuests, 'The most guests is below the fewest.')
  need('photos', (d.photos ?? []).every(p => p.alt.trim().length >= PHOTO_ALT_MIN), 'Say what each photo shows.')
  if (kind === 'new') {
    need('days', d.days.length, 'Choose the days you run it.')
    need('times', d.times.length, 'Give at least one start time.')
    need('places', d.places, `Say how many ${d.priceBasis === 'group' ? 'groups' : 'guests'} you can take at each time.`)
  }
  return out
}

/** What each state says to the partner */
export const LISTING_WORDS: Record<ListingStatus, { label: string, text: string, color: 'neutral' | 'info' | 'warning' | 'success' | 'error' }> = {
  draft: { label: 'Not sent yet', text: 'Fill it in, then send it to your host. Guests can\'t see it.', color: 'neutral' },
  submitted: { label: 'With your host', text: 'Your host is reading it. You can take it back to change something.', color: 'info' },
  changes: { label: 'Needs a change', text: 'Read your host\'s note, change it and send it again.', color: 'warning' },
  accepted: { label: 'Accepted', text: 'Your host took it on.', color: 'success' },
  declined: { label: 'Declined', text: 'Your host won\'t take this one. Their note says why.', color: 'error' }
}

/** `same`, where two answers can differ and still read alike: two photos may be described in the same words */
const FIELDS: { key: keyof ListingDetails, label: string, words: (d: ListingDetails) => string, same?: (a: ListingDetails, b: ListingDetails) => boolean }[] = [
  { key: 'name', label: 'Name', words: d => d.name },
  { key: 'kind', label: 'Kind', words: d => LISTING_KINDS[d.kind] ?? d.kind },
  { key: 'description', label: 'What guests do', words: d => d.description },
  { key: 'pricePesewas', label: 'Their price', words: d => d.pricePesewas == null ? '' : `${formatCedis(d.pricePesewas)} ${(LISTING_BASES[d.priceBasis] ?? d.priceBasis).toLowerCase()}` },
  { key: 'included', label: 'Included', words: d => d.included.join('; ') },
  { key: 'excluded', label: 'Not included', words: d => d.excluded.join('; ') },
  { key: 'meetingPoint', label: 'Where they meet', words: d => d.meetingPoint },
  { key: 'durationMinutes', label: 'How long', words: d => durationWords(d.durationMinutes) ?? '' },
  { key: 'maxGuests', label: 'Group size', words: d => d.maxGuests == null ? `From ${d.minGuests}` : `${d.minGuests} to ${d.maxGuests}` },
  { key: 'noticeHours', label: 'Notice needed', words: d => `${d.noticeHours} hours` },
  { key: 'outdoors', label: 'Outdoors', words: d => d.outdoors ? 'Yes' : 'No' },
  { key: 'photos', label: 'Photos', words: d => (d.photos ?? []).map((p, i) => `${i + 1}. ${p.alt}`).join('\n') || 'None', same: (a, b) => photosKey(a) === photosKey(b) }
]
const photosKey = (d: ListingDetails) => JSON.stringify((d.photos ?? []).map(p => [p.src, p.alt]))

/** Every answer in words, for the host to read; days and times only on a new one */
export function listingRows(d: ListingDetails, kind: ListingKind): { key: string, label: string, value: string }[] {
  const rows = FIELDS.map(f => ({ key: f.key as string, label: f.label, value: f.words(d) || 'Not said' }))
  if (kind === 'new') rows.push({ key: 'days', label: 'When', value: `${whenItRuns({ daysOfWeek: d.days, startTimes: d.times })}, ${d.places} ${d.priceBasis === 'group' ? d.places === 1 ? 'group' : 'groups' : 'places'} each time` })
  return rows
}

/** What a change alters, in words: only the rows that differ */
export function listingChanges(now: ListingDetails, next: ListingDetails): { key: string, label: string, from: string, to: string }[] {
  return FIELDS.filter(f => f.same ? !f.same(now, next) : f.words(now) !== f.words(next))
    .map(f => ({ key: f.key as string, label: f.label, from: f.words(now) || 'Not said', to: f.words(next) || 'Not said' }))
}

/**
 * What the partner itself changed since it started (`base`), beside what the
 * product says now: what the host set meanwhile is no change of the partner's
 */
export function partnersChanges(base: ListingDetails, now: ListingDetails, next: ListingDetails) {
  const theirs = new Set(listingChanges(base, next).map(c => c.key))
  return listingChanges(now, next).filter(c => theirs.has(c.key))
}

/** An address for a new product from its name, made different when any host already uses it: guests' addresses are shared */
export function listingSlug(name: string, taken: string[]): string {
  const base = name.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'experience'
  if (!taken.includes(base)) return base
  let n = 2
  while (taken.includes(`${base}-${n}`)) n++
  return `${base}-${n}`
}
