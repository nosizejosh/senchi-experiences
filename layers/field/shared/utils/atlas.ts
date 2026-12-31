/**
 * The atlas's rules (#1109, D453, D454), pure, shared by the server and the
 * back office; unit-tested in tests/unit/field/atlas.test.ts.
 *
 * An entry answers from what the office typed, then from the scout's prospect
 * it is, then from the entries merged into it. Nothing is copied, so a scout's
 * correction shows at once, and undoing a merge gives everything back.
 */
import { distanceMetres } from '../../../booking/shared/utils/liveDay'
import { normalisePhone } from '../../../themes/shared/utils/contact'
import type { AtlasRules } from './atlasRules'
import { checkPack, type PackRate, type PackView } from './packs'
import { areaFor, isPin, type Pin, type ProspectStatus, type ScoutArea } from './scouts'

export const ATLAS_STAGES = ['heard', 'located', 'verified', 'tried', 'bookable'] as const
export type AtlasStage = typeof ATLAS_STAGES[number]
export const ATLAS_STAGE_WORDS: Record<AtlasStage, string> = { heard: 'Heard of', located: 'Located', verified: 'Verified', tried: 'Tried', bookable: 'Bookable' }
const reached = (s: AtlasStage, at: AtlasStage) => ATLAS_STAGES.indexOf(s) >= ATLAS_STAGES.indexOf(at)

export const ATLAS_SOURCES = { scout: 'A scout', tip: 'A tip', lead: 'A lead we found', office: 'The office', catalogue: 'Already on sale' } as const
export type AtlasSource = keyof typeof ATLAS_SOURCES
export const ATLAS_CONSENTS = { not_asked: 'Not asked yet', yes: 'They said yes', no: 'They said no' } as const
export type AtlasConsent = keyof typeof ATLAS_CONSENTS
export const ATLAS_PHOTO_RIGHTS = { not_asked: 'Not asked yet', ours: 'We took them', allowed: 'We may use them', refused: 'We may not use them' } as const
export type AtlasPhotoRights = keyof typeof ATLAS_PHOTO_RIGHTS
export const ATLAS_TRIED = { good: 'Good to sell', again: 'Try it again', no: 'Not for us' } as const
export type AtlasTried = keyof typeof ATLAS_TRIED
export const ATLAS_PAPERS = { licence: 'Licence', insurance: 'Insurance', other: 'Another paper' } as const
export interface AtlasPaper { kind: keyof typeof ATLAS_PAPERS, until: string | null }
export const ATLAS_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

export const ATLAS_TEXT = { name: 100, sourceNote: 300, contactName: 80, about: 2000, seasonNote: 200, accessNote: 500, consentWho: 120, notSold: 500, notPhotographed: 500, photoRightsNote: 300, triedNote: 2000, papers: 10, category: 40 } as const

/** What the office typed on one entry */
export interface AtlasOwn {
  name: string | null, category: string | null, sourceNote: string | null, areaId: string | null, lat: number | null, lng: number | null, contactName: string | null, contactPhone: string | null, about: string | null
  rates: PackRate[], rateInWriting: boolean, days: number[], places: number | null, papers: AtlasPaper[], meetingLat: number | null, meetingLng: number | null, meetingNote: string | null, months: number[], seasonNote: string | null, accessNote: string | null
  consentWho: string | null, consent: AtlasConsent, consentOn: string | null, notForSale: boolean, notSold: string | null, notPhotographed: string | null, photoRights: AtlasPhotoRights, photoRightsNote: string | null
  verifiedOn: string | null, triedOn: string | null, triedResult: AtlasTried | null, triedNote: string | null
}
/** The scout's prospect an entry is */
export interface AtlasProspect extends Pin { id: string, name: string, category: string, areaId: string, contactName: string | null, contactPhone: string | null, status: ProspectStatus, /** The day we checked its pack with them by phone, while that still holds (#1106, D456) */ checkedOn: string | null, /** How our last test in person went */ tried: { on: string, result: AtlasTried, note: string | null } | null, /** The day of the last visit */ visitedOn: string | null, pack: PackView | null, photos: number, licences: number, insurances: number, scout: string | null }
/** What guests can book of it; `live` when they can */
export interface AtlasProduct { id: string, slug: string, name: string, live: boolean, testedOn: string | null, lat: number | null, lng: number | null }
export interface AtlasRow extends AtlasOwn { id: string, source: AtlasSource, mergedInto: string | null, mergedHow: 'phone' | 'name' | 'person' | null, createdAt: string, prospect: AtlasProspect | null, product: AtlasProduct | null }
/** One experience: the entry others were merged into first, then those, oldest first */
export type AtlasGroup = [AtlasRow, ...AtlasRow[]]

/** Every experience, with what was merged into it at any depth */
export function groupAtlas(rows: AtlasRow[]): AtlasGroup[] {
  const by = new Map(rows.map(r => [r.id, r]))
  const rootOf = (r: AtlasRow) => {
    const seen = new Set<string>()
    let at = r
    // Merges only ever join two that stand alone, so there are no rings; a ring would stop here rather than hang
    while (at.mergedInto && by.has(at.mergedInto) && !seen.has(at.id)) { seen.add(at.id); at = by.get(at.mergedInto)! }
    return at
  }
  const groups = new Map<string, AtlasRow[]>()
  for (const r of rows) {
    const root = rootOf(r)
    if (!groups.has(root.id)) groups.set(root.id, [root])
    if (r !== root) groups.get(root.id)!.push(r)
  }
  return [...groups.values()].map(([root, ...rest]) => [root!, ...rest.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))])
}

export interface AtlasFacts {
  name: string, category: string, about: string | null, pin: Pin | null, contactName: string | null, contactPhone: string | null, areaId: string | null, sourceNote: string | null
  rates: PackRate[], rateInWriting: boolean, days: number[], places: number | null, papers: AtlasPaper[], meeting: Pin | null, meetingNote: string | null, months: number[], seasonNote: string | null, /** The way there, the steps, the path when it rains */ accessNote: string | null
  consentWho: string | null, consent: AtlasConsent, consentOn: string | null, notForSale: boolean, /** Every part anyone said isn't for sale */ notSold: string | null, notPhotographed: string | null, photoRights: AtlasPhotoRights, photoRightsNote: string | null
  verifiedOn: string | null, /** We checked a scout's pack with them by phone */ packIn: boolean, triedOn: string | null, triedResult: AtlasTried | null, triedNote: string | null
  product: AtlasProduct | null, /** Every scout who found it was told no */ declined: boolean, photos: number, licences: number, insurances: number
}

const pinOf = (r: { lat: number | null, lng: number | null } | null | undefined): Pin | null => r && r.lat != null && r.lng != null ? { lat: r.lat, lng: r.lng } : null
const filled = <T>(v: T[] | null | undefined): T[] | null => v?.length ? v : null

/** What is known of one experience, all its reports taken together */
export function atlasFacts(group: AtlasGroup, areas: ScoutArea[] = [], edgeMetres = 0): AtlasFacts {
  /** The first report that says, each by what the office typed on it and then by its scout */
  const first = <T>(f: (r: AtlasRow) => T | null | undefined): T | null => { for (const r of group) { const v = f(r); if (v != null) return v } return null }
  /** A rule somebody gave is never lost in a merge: every line, once each */
  const every = (f: (r: AtlasRow) => string | null) => [...new Set(group.flatMap(r => f(r)?.split('\n') ?? []))].join('\n') || null
  // A name and the phone beside it are one person's
  const contacts = group.map(r => ({ name: r.contactName ?? r.prospect?.contactName ?? null, phone: r.contactPhone ?? r.prospect?.contactPhone ?? null }))
  const contact = contacts.find(c => c.phone) ?? contacts.find(c => c.name)
  const rated = group.find(r => r.rates.length || r.prospect?.pack?.rates.length)
  const met = group.find(r => pinOf({ lat: r.meetingLat, lng: r.meetingLng }) || r.prospect?.pack?.meeting)
  // The newest answer stands; of two on one day, or with no day, the no. A no to a photo stands whoever else said yes
  const asked = group.filter(r => r.consent !== 'not_asked').sort((a, b) => (b.consentOn ?? '').localeCompare(a.consentOn ?? '') || Number(b.consent === 'no') - Number(a.consent === 'no'))[0]
  const rights = group.find(r => r.photoRights === 'refused') ?? group.find(r => r.photoRights !== 'not_asked')
  // The last time anyone tried it: what the office typed, or the test of a scout's pack. Of two on one day, what was typed
  const tried = group.flatMap(r => [r.triedOn ? { on: r.triedOn, result: r.triedResult, note: r.triedNote } : null, r.prospect?.tried ?? null]).filter(t => t !== null).sort((a, b) => b.on.localeCompare(a.on))[0]
  const product = first(r => r.product)
  const typed = first(r => pinOf(r) ? { pin: pinOf(r)!, areaId: null } : r.prospect ? { pin: pinOf(r.prospect)!, areaId: r.prospect.areaId } : null)
  const pin = typed?.pin ?? pinOf(product)
  const filedIn = (id: string | null | undefined) => !!id && areas.find(a => a.id === id)?.open !== false
  const prospects = group.flatMap(r => r.prospect ? [r.prospect] : [])
  const lastVisit = prospects.map(p => p.visitedOn ?? '').sort().at(-1) ?? ''
  const sum = (f: (p: AtlasProspect) => number) => prospects.reduce((n, p) => n + f(p), 0)
  return {
    name: first(r => r.name ?? r.prospect?.name) ?? '', category: first(r => r.category ?? r.prospect?.category) ?? '', about: first(r => r.about), sourceNote: group[0].sourceNote,
    pin, contactName: contact?.name ?? null, contactPhone: contact?.phone ?? null,
    // A scout's own filing stands until the pin is typed over or that area is closed; no pin at all: where somebody said it roughly is
    areaId: (filedIn(typed?.areaId) ? typed!.areaId : null) ?? (pin ? areaFor(pin, areas, edgeMetres)?.id ?? typed?.areaId : first(r => r.areaId)) ?? null,
    rates: filled(rated?.rates) ?? rated?.prospect?.pack?.rates ?? [], rateInWriting: !!rated?.rateInWriting,
    days: first(r => filled(r.days) ?? filled(r.prospect?.pack?.days)) ?? [], places: first(r => r.places ?? r.prospect?.pack?.places),
    papers: first(r => filled(r.papers)) ?? [], meeting: met ? pinOf({ lat: met.meetingLat, lng: met.meetingLng }) ?? met.prospect!.pack!.meeting : null, meetingNote: first(r => r.meetingNote ?? r.prospect?.pack?.meetingNote),
    months: first(r => filled(r.months)) ?? [], seasonNote: first(r => r.seasonNote), accessNote: first(r => r.accessNote),
    consentWho: asked?.consentWho ?? first(r => r.consentWho), consent: asked?.consent ?? 'not_asked', consentOn: asked?.consentOn ?? null,
    notForSale: group.some(r => r.notForSale), notSold: every(r => r.notSold), notPhotographed: every(r => r.notPhotographed), photoRights: rights?.photoRights ?? 'not_asked', photoRightsNote: rights?.photoRightsNote ?? first(r => r.photoRightsNote),
    verifiedOn: first(r => r.verifiedOn), packIn: prospects.some(p => p.status !== 'declined' && p.checkedOn),
    triedOn: tried?.on ?? product?.testedOn ?? null, triedResult: tried?.result ?? (product?.testedOn ? 'good' : null), triedNote: tried?.note ?? null,
    product, declined: prospects.length > 0 && prospects.every(p => p.status === 'declined') && !(asked?.consent === 'yes' && (asked.consentOn ?? '') >= lastVisit),
    photos: sum(p => p.photos), licences: sum(p => p.licences), insurances: sum(p => p.insurances)
  }
}

/** The furthest it has come. Without a pin and somebody to ask, it is only heard of, whatever else is written */
export function atlasStage(f: Pick<AtlasFacts, 'pin' | 'contactName' | 'contactPhone' | 'product' | 'triedResult' | 'verifiedOn' | 'packIn'>): AtlasStage {
  if (f.product?.live) return 'bookable'
  if (!f.pin || !(f.contactPhone || f.contactName)) return 'heard'
  if (f.triedResult === 'good') return 'tried'
  return f.verifiedOn || f.packIn ? 'verified' : 'located'
}
/** Nobody may sell it, or whoever may say yes said no: known, and no help to an area that has nothing */
export const atlasOff = (f: Pick<AtlasFacts, 'notForSale' | 'consent' | 'declined' | 'product'>) => !f.product?.live && (f.notForSale || f.consent === 'no' || f.declined)

/** What the next stage waits for, in a few words */
export function atlasNext(f: AtlasFacts): string {
  const stage = atlasStage(f)
  if (stage === 'bookable') return 'Guests can book it.'
  if (atlasOff(f)) return f.notForSale ? 'Not for sale.' : 'They said no.'
  if (stage === 'heard') return !f.pin && !f.contactPhone && !f.contactName ? 'Needs a pin and a contact.' : f.pin ? 'Needs a contact.' : 'Needs a pin.'
  if (stage === 'located') return 'Needs its pack and our call, or the day you checked it.'
  if (stage === 'verified') return f.triedResult === 'again' ? 'Tried once. Needs trying again.' : f.triedResult === 'no' ? 'Tried, and not for us.' : 'Needs somebody to try it.'
  return f.product ? 'Needs publishing.' : 'Needs a listing guests can book.'
}

/* ---- the same experience twice ---- */

/** A name as it is compared: no capitals, accents, spaces or marks */
export const nameKey = (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').replace(/^the(?=.{3})/, '')
const pairs = (s: string) => { const n = new Map<string, number>(); for (let i = 0; i < s.length - 1; i++) n.set(s.slice(i, i + 2), (n.get(s.slice(i, i + 2)) ?? 0) + 1); return n }
/** How much two names are the same, 0 to 100: the pairs of letters they share */
export function namesAlike(a: string, b: string): number {
  const [x, y] = [nameKey(a), nameKey(b)]
  if (!x || !y) return 0
  if (x === y) return 100
  if (x.length < 2 || y.length < 2) return 0
  const [p, r] = [pairs(x), pairs(y)]
  let shared = 0
  for (const [k, n] of p) shared += Math.min(n, r.get(k) ?? 0)
  return Math.round(200 * shared / (x.length + y.length - 2))
}

export type SameAs = { sure: boolean, by: 'phone' | 'name' }
type Comparable = Pick<AtlasFacts, 'name' | 'category' | 'pin' | 'contactPhone' | 'product'>
/**
 * Whether two entries are one experience. Sure, and merged by itself, only
 * with the same name and kind, and the same place and phone, or one of those
 * two with the other not known. A phone alone is never enough: one owner can
 * have a boat and a kitchen. Anything less is asked. Null: two things.
 */
export function sameExperience(a: Comparable, b: Comparable, rules: Pick<AtlasRules, 'nearMetres' | 'alikePercent'>): SameAs | null {
  // Two things a guest can book are two experiences
  if (a.product && b.product) return null
  const near = a.pin && b.pin ? distanceMetres(a.pin, b.pin) <= rules.nearMetres : null
  const phone = a.contactPhone && b.contactPhone ? a.contactPhone === b.contactPhone : null
  if (near === false && !phone) return null
  const named = namesAlike(a.name, b.name) >= rules.alikePercent
  const by = phone ? 'phone' : 'name'
  if (!named) return near && phone ? { sure: false, by } : null
  const known = [near, phone].filter(v => v !== null)
  return { sure: nameKey(a.name) === nameKey(b.name) && a.category === b.category && known.length > 0 && known.every(Boolean), by }
}

/* ---- the grid ---- */

export interface AtlasCategory { key: string, name: string, retired: boolean }
export interface CoverCell { category: string, heard: number, located: number, bookable: number, /** What there isn't enough of, against R23 */ gap: 'located' | 'bookable' | null }
export interface CoverRow { areaId: string, area: string, cells: CoverCell[] }
export interface AtlasCoverage { rows: CoverRow[], /** In no open area */ elsewhere: { heard: number, located: number, bookable: number }, cells: number, covered: number }
export interface CoverEntry { stage: AtlasStage, category: string, areaId: string | null, off: boolean }

/** Whether an experience is one of a cell's count: found is from located on and may be sold, bookable is what guests can book */
export const countsAs = (e: Pick<CoverEntry, 'stage' | 'off'>, what: 'heard' | 'located' | 'bookable') => what === 'bookable' ? e.stage === 'bookable' : !e.off && (what === 'heard' ? e.stage === 'heard' : reached(e.stage, 'located'))

/** How many experiences each open area has of each kind. Located counts everything from located on, so bookable is part of it */
export function atlasCoverage(entries: CoverEntry[], areas: Array<Pick<ScoutArea, 'id' | 'name' | 'open'>>, categories: AtlasCategory[], limits: { located: number | null, bookable: number | null }): AtlasCoverage {
  const open = areas.filter(a => a.open)
  const count = (list: CoverEntry[]) => ({ heard: list.filter(e => countsAs(e, 'heard')).length, located: list.filter(e => countsAs(e, 'located')).length, bookable: list.filter(e => countsAs(e, 'bookable')).length })
  const inArea = Map.groupBy(entries, e => open.some(a => a.id === e.areaId) ? e.areaId! : '')
  const rows = open.map((a): CoverRow => ({
    areaId: a.id, area: a.name,
    cells: categories.map((c) => {
      const n = count((inArea.get(a.id) ?? []).filter(e => e.category === c.key))
      return { category: c.key, ...n, gap: c.retired ? null : limits.located != null && n.located < limits.located ? 'located' : limits.bookable != null && n.bookable < limits.bookable ? 'bookable' : null }
    })
  }))
  const asked = new Set(categories.filter(c => !c.retired).map(c => c.key))
  const cells = rows.flatMap(r => r.cells).filter(c => asked.has(c.category))
  return { rows, elsewhere: count(inArea.get('') ?? []), cells: cells.length, covered: cells.filter(c => !c.gap).length }
}

/** R23's measure, `atlas_coverage`, part by part: the share of cells with enough, then each cell's two counts. A share is in hundredths of a percent, as every measure's (D431) */
export function coverageParts(c: AtlasCoverage): Array<{ part: string, unit: 'bp' | 'count', value: number | null, top?: number, bottom?: number, /** No value has a reason, never 0 */ why?: 'no_areas' }> {
  return [
    c.cells ? { part: '', unit: 'bp', value: Math.round(c.covered * 10_000 / c.cells), top: c.covered, bottom: c.cells } : { part: '', unit: 'bp', value: null, why: 'no_areas' },
    ...c.rows.flatMap(r => r.cells.flatMap(x => [{ part: `located:${r.areaId}:${x.category}`, unit: 'count' as const, value: x.located }, { part: `bookable:${r.areaId}:${x.category}`, unit: 'count' as const, value: x.bookable }]))
  ]
}

/* ---- what is typed ---- */

export type AtlasChange = Partial<AtlasOwn> & { productId?: string | null }
const words = (v: string | null | undefined) => (v ?? '').replace(/[^\S\n]+/g, ' ').trim() || null
const DAY = /^\d{4}-\d{2}-\d{2}$/
const isDay = (d: unknown): d is string => typeof d === 'string' && DAY.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d)
const SAID: Partial<Record<keyof AtlasOwn, string>> = { name: 'the name', sourceNote: 'where we heard of it', contactName: 'the contact\'s name', about: 'what it is', seasonNote: 'the note on the season', accessNote: 'the notes on getting there', consentWho: 'who may say yes', notSold: 'what isn\'t for sale', notPhotographed: 'what must not be photographed', photoRightsNote: 'the note on the photos', triedNote: 'the notes on trying it' }

/** Each answer sent, as it is kept, or the first thing to put right. What wasn't sent is left out */
export function checkAtlas(given: AtlasChange, today: string): { fields: AtlasChange } | { problem: string } {
  const out: Record<string, unknown> = { ...given }
  for (const [key, what] of Object.entries(SAID) as Array<[keyof typeof ATLAS_TEXT & keyof AtlasOwn, string]>) {
    if (!(key in given)) continue
    const v = words(given[key] as string | null)
    if (v && v.length > ATLAS_TEXT[key]) return { problem: `Keep ${what} under ${ATLAS_TEXT[key]} characters.` }
    out[key] = v
  }
  if (out.name != null && (out.name as string).length < 2) return { problem: 'Give it a name.' }
  if (given.contactPhone != null) {
    const typed = words(given.contactPhone)
    out.contactPhone = typed ? normalisePhone(typed) : null
    if (typed && !out.contactPhone) return { problem: 'That phone number doesn\'t look right. Write it like 024 123 4567.' }
  }
  for (const [lat, lng, what] of [['lat', 'lng', 'The pin'], ['meetingLat', 'meetingLng', 'Where guests meet']] as const) {
    if (!(lat in given) && !(lng in given)) continue
    const none = given[lat] == null && given[lng] == null
    if (!none && !isPin({ lat: given[lat], lng: given[lng] })) return { problem: `${what} is two numbers, like 6.20361, 0.08912.` }
    out[lat] = given[lat] ?? null
    out[lng] = given[lng] ?? null
  }
  const pack = checkPack(Object.fromEntries((['rates', 'days', 'places', 'meetingNote'] as const).filter(k => k in given).map(k => [k, given[k]])))
  if ('problem' in pack) return pack
  Object.assign(out, pack.fields)
  // An answer has a day, today's unless another is given, so the newest can stand; one taken back has none
  if (given.consent) out.consentOn = given.consent === 'not_asked' ? null : given.consentOn ?? today
  if (given.months) {
    if (!given.months.every(m => Number.isInteger(m) && m >= 1 && m <= 12)) return { problem: 'Choose the months.' }
    out.months = [...new Set(given.months)].sort((a, b) => a - b)
  }
  if (given.papers) {
    if (given.papers.length > ATLAS_TEXT.papers) return { problem: `Keep it to ${ATLAS_TEXT.papers} papers.` }
    if (!given.papers.every(p => Object.hasOwn(ATLAS_PAPERS, p.kind) && (p.until === null || isDay(p.until)))) return { problem: 'Give each paper what it is and the day it runs out.' }
  }
  for (const [key, what] of [['consentOn', 'they answered'], ['verifiedOn', 'you checked it'], ['triedOn', 'you tried it']] as const) {
    const v = given[key]
    if (v == null) continue
    if (!isDay(v)) return { problem: `Give the day ${what}.` }
    if (v > today) return { problem: `The day ${what} can't be after today.` }
  }
  if ('triedOn' in given || 'triedResult' in given) {
    if ((given.triedOn == null) !== (given.triedResult == null)) return { problem: 'Give the day you tried it and what you thought.' }
  }
  return { fields: out as AtlasChange }
}

/** Months in words: "Mar to Aug", "Jan, Jun", "All year" */
export function seasonWords(months: number[]): string {
  if (!months.length) return 'Not said'
  if (months.length === 12) return 'All year'
  // One run, over the new year too: Nov, Dec, Jan is Nov to Jan
  const start = months.find(m => !months.includes(m === 1 ? 12 : m - 1))!
  const run = months.map((_, i) => (start - 1 + i) % 12 + 1)
  if (months.length > 2 && run.every(m => months.includes(m))) return `${ATLAS_MONTHS[run[0]! - 1]} to ${ATLAS_MONTHS[run.at(-1)! - 1]}`
  return months.map(m => ATLAS_MONTHS[m - 1]).join(', ')
}
