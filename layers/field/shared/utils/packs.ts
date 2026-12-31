/**
 * A prospect's pack (#1103, D444): what one thing they offer needs before we
 * can sell it, what is still missing, and which answers clash. Pure, shared
 * by the server and the phone, so both say the same; unit-tested in
 * tests/unit/field/packs.test.ts.
 */
import type { StopKind } from '../../../catalogue/shared/utils/dayLayout'
import { formatCedis, priceBasisLabel } from '../../../catalogue/shared/utils/money'
import { checkGateWords, gateMetres, gateWhere, isGatePoint, type GatePlace, type GateSide } from '../../../gates/shared/utils/gate'
import type { PackRules } from './packRules'
import { isPin, pinWords, type Pin, type ProspectCategory } from './scouts'

/** What a guest would buy: the kinds a product can be, in a scout's words. `other` is what we can't sell yet */
export const PACK_KINDS = {
  experience: 'Something to do', meal: 'A meal', day_pass: 'A day pass', stay_night: 'A night\'s stay', transfer: 'A ride there', add_on: 'An extra, like a cake or flowers', other: 'Something else'
} as const satisfies Record<StopKind | 'other', string>
export type PackKind = keyof typeof PACK_KINDS

/** How a guest gets it: a product's booking modes */
export const PACK_MODES = {
  instant: { label: 'Booked at once', help: 'The days and places you write down are always free to sell.' },
  on_request: { label: 'They say yes first', help: 'We ask them each time. They answer yes or no.' },
  quote: { label: 'Priced each time', help: 'Every group is different, so they give a price.' }
} as const
export type PackMode = keyof typeof PACK_MODES

export const PACK_OUTINGS = { water: 'On the water', tour: 'A guided tour', neither: 'Neither' } as const
export type PackOuting = keyof typeof PACK_OUTINGS

export const PACK_BASES = { per_person: 'a person', group: 'a group', car: 'a car', night: 'a night' } as const
export type PackBasis = keyof typeof PACK_BASES
export interface PackRate { label: string, pesewas: number, basis: PackBasis }

/** Monday first, as people say a week; the numbers are the schedule's, 0 for Sunday */
export const PACK_DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']] as const

/** The longest answers there are: a product's own limits, or what a phone's screen can show */
export const PACK_LIMITS = { rates: 12, rateLabel: 60, pesewas: 100_000_000, included: 20, line: 160, places: 500, noticeHours: 1440, meetingNote: 200, takenBy: 80, words: 2000 } as const

/** The rest of their gate, beside its pin (`meeting`) and its line (`meetingNote`): what guests' link is drawn from once we sell them (#1307, D484). `on`: the day the scout stood there */
export interface PackGate { landmark: string | null, landmarkPin: Pin | null, landmarkWithin: number | null, place: GatePlace | null, side: GateSide | null, from: string | null, to: string | null, within: number | null, on: string | null, spot: { x: number, y: number } | null }
export interface PackFields {
  kind: PackKind | null
  bookingMode: PackMode | null
  outing: PackOuting | null
  rates: PackRate[]
  included: string[]
  days: number[]
  places: number | null
  noticeHours: number | null
  meeting: Pin | null
  meetingNote: string | null
  /** Missing from a pack a phone kept before it */
  gate?: PackGate | null
  /** What happens there, as the partner says it (#1104); missing from a pack a phone kept before it */
  words?: string | null
}
export type PackField = keyof PackFields
export type PackStatus = 'draft' | 'submitted'
export interface PackView extends PackFields { status: PackStatus, submittedAt: string | null }

export const PHOTO_KINDS = { photo: 'Photo', licence: 'Licence', insurance: 'Insurance', gate: 'Their gate' } as const
export type FieldPhotoKind = keyof typeof PHOTO_KINDS
/** Who took it is null when the scout did */
export interface FieldPhotoView { id: string, kind: FieldPhotoKind, takenBy: string | null }

export const emptyPack = (category?: ProspectCategory): PackView => ({
  kind: null, bookingMode: null, outing: category === 'water' ? 'water' : null, rates: [], included: [], days: [], places: null, noticeHours: null, meeting: null, meetingNote: null, gate: null, words: null, status: 'draft', submittedAt: null
})

const words = (v: unknown) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''
const oneOf = <T extends string>(list: Record<T, unknown>, v: unknown): v is T => typeof v === 'string' && Object.hasOwn(list, v)
const whole = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max

/** Each answer as it is kept, or what is wrong with it. Empty is always allowed: a pack is filled in bit by bit */
const CHECKS: { [K in PackField]: (v: unknown) => { value: PackFields[K] } | { problem: string } } = {
  kind: v => v === null || oneOf(PACK_KINDS, v) ? { value: v } : { problem: 'Choose what a guest would buy.' },
  bookingMode: v => v === null || oneOf(PACK_MODES, v) ? { value: v } : { problem: 'Choose how it is booked.' },
  outing: v => v === null || oneOf(PACK_OUTINGS, v) ? { value: v } : { problem: 'Say whether it is on the water or a tour.' },
  rates: (v) => {
    if (!Array.isArray(v) || v.length > PACK_LIMITS.rates) return { problem: `Keep it to ${PACK_LIMITS.rates} prices.` }
    const out: PackRate[] = []
    for (const r of v as Partial<PackRate>[]) {
      const label = words(r?.label)
      if (!label) return { problem: 'Say what each price is for.' }
      if (label.length > PACK_LIMITS.rateLabel) return { problem: `Keep what a price is for under ${PACK_LIMITS.rateLabel} characters.` }
      if (!whole(r?.pesewas, 1, PACK_LIMITS.pesewas)) return { problem: `Give a price for ${label}.` }
      if (!oneOf(PACK_BASES, r?.basis)) return { problem: `Say what the price for ${label} is per.` }
      out.push({ label, pesewas: r!.pesewas!, basis: r!.basis as PackBasis })
    }
    return { value: out }
  },
  included: (v) => {
    if (!Array.isArray(v)) return { problem: 'Write what is included, one on each line.' }
    const lines = v.map(words).filter(Boolean)
    if (lines.length > PACK_LIMITS.included) return { problem: `Keep it to ${PACK_LIMITS.included} lines.` }
    return lines.some(l => l.length > PACK_LIMITS.line) ? { problem: `Keep each line under ${PACK_LIMITS.line} characters.` } : { value: lines }
  },
  days: v => Array.isArray(v) && v.every(d => whole(d, 0, 6)) ? { value: [...new Set(v as number[])].sort((a, b) => a - b) } : { problem: 'Choose the days.' },
  places: v => v === null || whole(v, 1, PACK_LIMITS.places) ? { value: v as number | null } : { problem: `How many they take is from 1 to ${PACK_LIMITS.places}.` },
  noticeHours: v => v === null || whole(v, 0, PACK_LIMITS.noticeHours) ? { value: v as number | null } : { problem: `The notice is up to ${PACK_LIMITS.noticeHours / 24} days.` },
  meeting: v => v === null ? { value: null } : isPin(v) ? { value: { lat: v.lat, lng: v.lng } } : { problem: 'Set where guests meet them.' },
  meetingNote: v => words(v).length > PACK_LIMITS.meetingNote ? { problem: `Keep it under ${PACK_LIMITS.meetingNote} characters.` } : { value: words(v) || null },
  gate: (v) => {
    if (v === null) return { value: null }
    const g = (v ?? {}) as Partial<PackGate>
    const c = checkGateWords({ ...g, look: null }, { road: false })
    if ('problem' in c) return c
    const metres = (n: unknown) => typeof n === 'number' && n >= 0 && n < 100_000 ? Math.round(n) : null
    const { look: _look, ...words } = c.words
    const pin = words.landmark && isGatePoint(g.landmarkPin) ? { lat: g.landmarkPin.lat, lng: g.landmarkPin.lng } : null
    const spot = g.spot && whole(g.spot.x, 0, 100) && whole(g.spot.y, 0, 100) ? { x: g.spot.x, y: g.spot.y } : null
    return { value: { ...words, landmarkPin: pin, landmarkWithin: pin ? metres(g.landmarkWithin) : null, within: metres(g.within), on: typeof g.on === 'string' && /^\d{4}-\d\d-\d\d$/.test(g.on) ? g.on : null, spot } }
  },
  // Theirs, so its lines stay as they were written
  words: v => typeof v === 'string' && v.trim().length > PACK_LIMITS.words ? { problem: `Keep it under ${PACK_LIMITS.words} characters.` } : { value: typeof v === 'string' ? v.trim() || null : null }
}
/** Where their gate is, as guests will read it (#1307); null for a pin alone */
export function packGateWords(p: Pick<PackFields, 'gate' | 'meeting'>): string | null {
  const g = p.gate
  if (!g?.landmark) return null
  const metres = p.meeting ? gateMetres(p.meeting, g.landmarkPin, (g.within ?? 0) + (g.landmarkWithin ?? 0)) : null
  return gateWhere({ ...g, look: null, metres }, true)
}
export const PACK_FIELDS = Object.keys(CHECKS) as PackField[]

/** The answers given, as they are kept, or the first thing to put right. A name that isn't an answer of a pack is left out */
export function checkPack(given: Partial<Record<PackField, unknown>>): { fields: Partial<PackFields> } | { problem: string } {
  const out: Record<string, unknown> = {}
  for (const key of PACK_FIELDS) {
    if (!(key in given)) continue
    const r = CHECKS[key](given[key])
    if ('problem' in r) return r
    out[key] = r.value
  }
  return { fields: out as Partial<PackFields> }
}

export type PackItemKey = 'sell' | 'rates' | 'included' | 'words' | 'days' | 'notice' | 'meeting' | 'photos' | 'licence' | 'insurance'
export interface PackItem { key: PackItemKey, label: string, needed: boolean, done: boolean, /** What is there, or what is asked for */ words: string }

export const noticeWords = (hours: number) => hours === 0 ? 'Same day' : hours % 24 ? `${hours} ${hours === 1 ? 'hour' : 'hours'}` : `${hours / 24} ${hours === 24 ? 'day' : 'days'}`
export const rateWords = (r: PackRate) => `${formatCedis(r.pesewas)} ${priceBasisLabel(r.basis)}`
export const packDayWords = (days: number[]) => days.length === 7 ? 'Every day' : PACK_DAYS.filter(([d]) => days.includes(d)).map(([, name]) => name).join(', ')
export const papersNeeded = (outing: PackOuting | null, rules: Pick<PackRules, 'papers'>) => rules.papers === 'always' || (rules.papers === 'water_tour' && (outing === 'water' || outing === 'tour'))

/** Every part of a pack in the order it is asked: what is there, and whether it must be. The meter and the server's check are both this */
export function packItems(p: PackFields, photos: Array<{ kind: FieldPhotoKind }>, rules: PackRules): PackItem[] {
  const shots = photos.filter(x => x.kind === 'photo').length
  const paper = (kind: 'licence' | 'insurance') => photos.some(x => x.kind === kind)
  const papers = papersNeeded(p.outing, rules)
  const need = (v: string) => v === 'yes'
  return [
    { key: 'sell', label: 'What we\'d sell', needed: true, done: !!p.kind && p.kind !== 'other' && !!p.bookingMode && !!p.outing, words: p.kind === 'other' ? 'We can\'t sell this yet' : [p.kind && PACK_KINDS[p.kind], p.bookingMode && PACK_MODES[p.bookingMode].label.toLowerCase()].filter(Boolean).join(', ') || 'What a guest buys, and how' },
    { key: 'rates', label: 'What they charge', needed: need(rules.rates), done: p.rates.length > 0, words: p.rates.length ? `${rateWords(p.rates[0]!)}${p.rates.length > 1 ? `, and ${p.rates.length - 1} more` : ''}` : 'Every price, as they say it' },
    { key: 'included', label: 'What\'s included', needed: need(rules.included), done: p.included.length > 0, words: p.included.join(', ') || 'What a guest gets for that' },
    { key: 'words', label: 'In their own words', needed: need(rules.words), done: !!p.words, words: p.words ? 'Written down' : 'What happens there, as they say it' },
    { key: 'days', label: 'Days and places', needed: need(rules.days), done: p.days.length > 0 && p.places != null, words: [packDayWords(p.days), p.places && `${p.places} each time`].filter(Boolean).join(', ') || 'When it runs, and for how many' },
    { key: 'notice', label: 'Notice they need', needed: need(rules.notice), done: p.noticeHours != null, words: p.noticeHours != null ? noticeWords(p.noticeHours) : 'How long before' },
    { key: 'meeting', label: 'Where guests meet them', needed: need(rules.meeting), done: !!p.meeting, words: p.meeting ? p.meetingNote ?? p.gate?.landmark ?? pinWords(p.meeting) : 'The gate, and the place everybody knows' },
    { key: 'photos', label: 'Photos', needed: rules.fewestPhotos > 0, done: shots >= Math.max(1, rules.fewestPhotos), words: rules.fewestPhotos > shots ? `${shots} of at least ${rules.fewestPhotos}` : `${shots} of up to ${rules.mostPhotos}` },
    { key: 'licence', label: 'Licence', needed: papers, done: paper('licence'), words: paper('licence') ? 'Photo there' : 'A photo of it' },
    { key: 'insurance', label: 'Insurance', needed: papers, done: paper('insurance'), words: paper('insurance') ? 'Photo there' : 'A photo of it' }
  ]
}

/** Answers are the same when they say the same, whatever object holds them */
export const sameAnswer = (a: unknown, b: unknown): boolean => {
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)])
    return Array.isArray(a) === Array.isArray(b) && [...keys].every(k => sameAnswer((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  }
  return (a ?? null) === (b ?? null)
}

/**
 * The answers another phone changed meanwhile: what is kept now is neither
 * what this phone saw (`was`) nor what it says. Two people changing different
 * answers don't clash, and a change sent twice is no clash with itself.
 */
export const clashes = (now: Record<string, unknown>, change: Record<string, unknown>, was: Record<string, unknown>) =>
  Object.keys(change).filter(k => !sameAnswer(now[k], change[k]) && !sameAnswer(now[k], was[k]))

/** "150", "1,250.50" or "GH₵150" in pesewas; null when it isn't a price */
export function parseCedis(text: string): number | null {
  const m = /^(?:gh₵|ghs|₵)?\s*(\d{1,3}(?:,\d{3})+|\d{1,7})(?:\.(\d{1,2}))?$/i.exec(text.trim())
  return m ? Number(m[1]!.replaceAll(',', '')) * 100 + Number((m[2] ?? '0').padEnd(2, '0')) : null
}
