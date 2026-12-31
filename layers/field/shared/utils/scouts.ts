/**
 * Scouts' words and checks (#1102, D441, D442), shared by the server and the
 * screens, so both refuse the same things. Pure; unit-tested in
 * tests/unit/field/scouts.test.ts.
 */
import { distanceMetres } from '../../../booking/shared/utils/liveDay'
import { normalisePhone } from '../../../themes/shared/utils/contact'
import type { FieldPhotoView, PackView } from './packs'
import type { ScoutCheck } from './verify'

/**
 * What a prospect offers. The kinds are data (`atlas_category`, #1109, D454):
 * the server gives them to the phone, and these nine, the ones the
 * migrations make (Places to stay came last, D486), are what a phone goes by
 * until it has heard them.
 */
export type ProspectCategory = string
export interface ScoutCategory { key: ProspectCategory, name: string, /** Offered no more; what is in it keeps its name */ retired: boolean }
export const FIRST_CATEGORIES: ScoutCategory[] = ([['water', 'On the water'], ['craft', 'Craft'], ['food', 'Food'], ['farm', 'Farm'], ['culture', 'Culture'], ['nature', 'Nature'], ['nightlife', 'Nightlife'], ['play', 'Play'], ['stay', 'Places to stay']] as const).map(([key, name]) => ({ key, name, retired: false }))
export const categoryName = (key: string, all: ScoutCategory[]) => all.find(c => c.key === key)?.name ?? 'Something else'

export const PROSPECT_STATUSES = { found: 'Found', talking: 'Talking', agreed: 'Agreed', declined: 'Said no' } as const
export type ProspectStatus = keyof typeof PROSPECT_STATUSES

/** What came of a visit, and what the prospect becomes; nobody there changes nothing */
export const VISIT_OUTCOMES = {
  met: { label: 'Talked to them', status: 'talking' },
  away: { label: 'Nobody there', status: null },
  agreed: { label: 'They want to join', status: 'agreed' },
  declined: { label: 'They said no', status: 'declined' }
} as const satisfies Record<string, { label: string, status: ProspectStatus | null }>
export type VisitOutcome = keyof typeof VISIT_OUTCOMES
export const isVisitOutcome = (v: unknown): v is VisitOutcome => typeof v === 'string' && Object.hasOwn(VISIT_OUTCOMES, v)

/** A chat after an agreement or a no doesn't take it back; only the next clear answer does */
export function statusAfter(now: ProspectStatus, outcome: VisitOutcome): ProspectStatus {
  const next = VISIT_OUTCOMES[outcome].status
  if (!next || (next === 'talking' && now === 'agreed')) return now
  return next
}

export const PROSPECT_LIMITS = { name: 100, contactName: 80, note: 1000 } as const
export const AREA_LIMITS = { name: 80, radiusMin: 100, radiusMax: 100_000 } as const

export interface Pin { lat: number, lng: number }
export const isPin = (p: unknown): p is Pin => {
  const { lat, lng } = (p ?? {}) as Partial<Pin>
  return typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
}

/** A pin as Google Maps copies it: "6.20361, 0.08912". Null when it isn't one */
export function parsePin(text: string): Pin | null {
  const m = /^\s*\(?\s*(-?\d{1,2}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*\)?\s*$/.exec(text)
  const pin = m ? { lat: Number(m[1]), lng: Number(m[2]) } : null
  return isPin(pin) ? pin : null
}
export const pinWords = (p: Pin) => `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`

export interface ScoutArea extends Pin { id: string, name: string, radiusMetres: number, open: boolean }

/** The open area a pin is in: the one whose middle is nearest, when it is in more than one; null outside them all */
export function areaFor(pin: Pin, areas: ScoutArea[], edgeMetres: number): ScoutArea | null {
  return areas.filter(a => a.open)
    .map(a => ({ a, d: distanceMetres(pin, a) }))
    .filter(x => x.d <= x.a.radiusMetres + edgeMetres)
    .sort((x, y) => x.d - y.d)[0]?.a ?? null
}

/** The same business: the same phone, this close. No phone, no answer: two stalls side by side are two businesses */
export const sameProspect = (a: Pin & { phone: string | null }, b: Pin & { phone: string | null }, metres: number) =>
  !!a.phone && a.phone === b.phone && distanceMetres(a, b) <= metres

export interface ProspectInput { name: string, category: string, lat: number, lng: number, contactName?: string | null, contactPhone?: string | null, note?: string | null }
export interface ProspectFields { name: string, category: ProspectCategory, lat: number, lng: number, contactName: string | null, contactPhone: string | null, note: string | null }

const words = (v: string | null | undefined) => (v ?? '').replace(/\s+/g, ' ').trim()

/** What to keep, or what to put right, said to the scout. A retired kind is still taken: the phone may not have heard */
export function checkProspect(p: ProspectInput, categories: ScoutCategory[] = FIRST_CATEGORIES): { fields: ProspectFields } | { problem: string } {
  const name = words(p.name)
  if (name.length < 2) return { problem: 'Give it a name.' }
  if (name.length > PROSPECT_LIMITS.name) return { problem: `Keep the name under ${PROSPECT_LIMITS.name} characters.` }
  if (!categories.some(c => c.key === p.category)) return { problem: 'Choose what they offer.' }
  if (!isPin(p)) return { problem: 'Set the pin.' }
  const typed = words(p.contactPhone)
  const contactPhone = typed ? normalisePhone(typed) : null
  if (typed && !contactPhone) return { problem: 'That phone number doesn\'t look right. Write it like 024 123 4567.' }
  const contactName = words(p.contactName)
  if (contactName.length > PROSPECT_LIMITS.contactName) return { problem: `Keep the contact's name under ${PROSPECT_LIMITS.contactName} characters.` }
  const note = (p.note ?? '').trim()
  if (note.length > PROSPECT_LIMITS.note) return { problem: `Keep the note under ${PROSPECT_LIMITS.note} characters.` }
  return { fields: { name, category: p.category, lat: p.lat, lng: p.lng, contactName: contactName || null, contactPhone, note: note || null } }
}

/** The longest a phone keeps something it hasn't sent, for the time it says; and how far its clock may run ahead */
export const PHONE_TIME = { agoMs: 5_184_000_000, aheadMs: 300_000 } as const

/** A time a phone says it was: never in the future, never older than a phone could have kept it. Null: use now */
export function phoneTime(iso: string | null | undefined, now = new Date()): Date | null {
  const at = iso ? new Date(iso) : null
  if (!at || Number.isNaN(at.getTime())) return null
  return at.getTime() <= now.getTime() + PHONE_TIME.aheadMs && at.getTime() >= now.getTime() - PHONE_TIME.agoMs ? at : null
}

export interface ProspectVisit { id: string, outcome: VisitOutcome, note: string | null, visitedAt: string }
export interface ProspectView extends ProspectFields { id: string, areaId: string, /** The area's name, there too once the scout is off it */ area: string, status: ProspectStatus, version: number, foundAt: string, updatedAt: string, visits: ProspectVisit[], /** Null until something is written in it */ pack: PackView | null, photos: FieldPhotoView[], /** Where its pack stands with us (#1106); missing from a list a phone kept before it */ check?: ScoutCheck | null }
