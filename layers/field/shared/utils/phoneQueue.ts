/**
 * What a scout did on their phone and hasn't been sent yet (#1103, D443):
 * each thing is the request it will be, kept in the order it was done. Pure:
 * what waits for what, and the list as the scout sees it with everything
 * waiting already in it. public/scout/sw.js sends the same queue with the app
 * closed and keeps the same rules; tests/unit/field/phone-queue.test.ts holds
 * the two together.
 */
import type { CheckInInput, CheckInShown } from './checkIns'
import { REPORT_KINDS, type FieldHome, type FieldReportInput, type ScoutReportView } from './fieldReports'
import { emptyPack, PACK_KINDS, PACK_MODES, PACK_OUTINGS, packDayWords, noticeWords, rateWords, type FieldPhotoView, type PackFields, type PackGate } from './packs'
import type { GoneWhy, OurPlaceView, PlaceUse, StarterView } from './starter'
import { categoryName, FIRST_CATEGORIES, pinWords, statusAfter, VISIT_OUTCOMES, type Pin, type ProspectInput, type ProspectView, type ProspectVisit, type ScoutCategory, type VisitOutcome } from './scouts'

export type AddInput = ProspectInput & { id: string, foundAt: string, /** The starter place it was (#1306) */ starter?: string | null }
/** What a scout saw standing at a place that goes on our map (#1306) */
export interface PlaceSaid { use: string, name: string, lat: number, lng: number, provedAt: string }
interface Sent { method: 'POST' | 'PATCH' | 'DELETE', /** After /api/scout/<organisation>/ */ path: string }
export type Doing =
  | { kind: 'add', send: Sent & { body: AddInput } }
  | { kind: 'change', send: Sent & { body: { change: Partial<ProspectInput>, was: Partial<ProspectInput> } } }
  | { kind: 'visit', send: Sent & { body: { id: string, outcome: VisitOutcome, note: string | null, visitedAt: string } } }
  | { kind: 'pack', send: Sent & { body: { change: Partial<PackFields>, was: Partial<PackFields> } } }
  /** The picture itself is beside it on the phone, under the photo's own id */
  /** `told`: what the privacy notice of the app that kept it says about papers: that an AI may read one (`true`, #1104, D489), and that the host keeps a copy too (`host`, #1346). Missing from one kept before both */
  | { kind: 'photo', send: Sent & { photo: FieldPhotoView, told?: true | 'host' } }
  | { kind: 'photo-off', send: Sent & { photo: FieldPhotoView } }
  /** `seen`: the last time we sent it back that the scout had read, so a send that arrives late never hides a newer one (#1106). Missing from one kept before that */
  | { kind: 'send', send: Sent & { body?: { seen: string | null } } }
  | { kind: 'back', send: Sent }
  /** A place proved, one of ours checked again, and a starter place that isn't one to keep (#1306). `prospect` is then the place's id */
  | { kind: 'place', send: Sent & { body: PlaceSaid & { id: string, starter: string | null } } }
  | { kind: 'place-again', send: Sent & { body: PlaceSaid & { /** What the phone showed, so what the office put right since isn't undone */ was: { name: string, use: string } } } }
  | { kind: 'starter-gone', send: Sent & { body: { why: GoneWhy } } }
  /** A problem from the field, its picture after it, and a day out (#1108). `prospect` is then the report's or the check-in's id */
  | { kind: 'report', send: Sent & { body: FieldReportInput } }
  | { kind: 'report-photo', send: Sent & { photo: { id: string } } }
  | { kind: 'check-in', send: Sent & { body: CheckInInput } }
  | { kind: 'check-out', send: Sent & { body: { at: string } } }
export type QueueKind = Doing['kind']
/** `seq` is its place in the order, given by the phone's store; one put right keeps its place */
export type Queued = Doing & { seq: number, slug: string, user: string, at: string, prospect: string, name: string }
export type Undone = Doing & { slug: string, user: string, at: string, prospect: string, name: string }
/** One the server refused, with what it said, and for a clash what the answers are now */
export interface Stuck { seq: number, slug: string, user: string, entry: Queued, said: string, reason: string, now: Record<string, unknown> | null, /** The one they have already, for a duplicate */ theirs: string | null }

const P = (id: string) => `prospects/${id}`
/** The requests, one place for their addresses */
export const DO = {
  add: (body: AddInput): Doing => ({ kind: 'add', send: { method: 'POST', path: 'prospects', body } }),
  change: (id: string, change: Partial<ProspectInput>, was: Partial<ProspectInput>): Doing => ({ kind: 'change', send: { method: 'PATCH', path: P(id), body: { change, was } } }),
  visit: (id: string, body: { id: string, outcome: VisitOutcome, note: string | null, visitedAt: string }): Doing => ({ kind: 'visit', send: { method: 'POST', path: `${P(id)}/visits`, body } }),
  pack: (id: string, change: Partial<PackFields>, was: Partial<PackFields>): Doing => ({ kind: 'pack', send: { method: 'PATCH', path: `${P(id)}/pack`, body: { change, was } } }),
  photo: (id: string, photo: FieldPhotoView): Doing => ({ kind: 'photo', send: { method: 'POST', path: `${P(id)}/photos`, photo, told: 'host' } }),
  photoOff: (id: string, photo: FieldPhotoView): Doing => ({ kind: 'photo-off', send: { method: 'DELETE', path: `${P(id)}/photos/${photo.id}`, photo } }),
  send: (id: string, seen: string | null): Doing => ({ kind: 'send', send: { method: 'POST', path: `${P(id)}/pack/send`, body: { seen } } }),
  back: (id: string): Doing => ({ kind: 'back', send: { method: 'POST', path: `${P(id)}/pack/take-back` } }),
  place: (body: PlaceSaid & { id: string, starter: string | null }): Doing => ({ kind: 'place', send: { method: 'POST', path: 'places', body } }),
  placeAgain: (id: string, body: PlaceSaid & { was: { name: string, use: string } }): Doing => ({ kind: 'place-again', send: { method: 'PATCH', path: `places/${id}`, body } }),
  starterGone: (id: string, why: GoneWhy): Doing => ({ kind: 'starter-gone', send: { method: 'POST', path: `starter/${id}/gone`, body: { why } } }),
  report: (body: FieldReportInput): Doing => ({ kind: 'report', send: { method: 'POST', path: 'reports', body } }),
  reportPhoto: (report: string, id: string): Doing => ({ kind: 'report-photo', send: { method: 'POST', path: `reports/${report}/photo`, photo: { id } } }),
  checkIn: (body: CheckInInput): Doing => ({ kind: 'check-in', send: { method: 'POST', path: 'check-ins', body } }),
  checkOut: (id: string, at: string): Doing => ({ kind: 'check-out', send: { method: 'POST', path: `check-ins/${id}/out`, body: { at } } })
}

/**
 * Whether something held up holds up a later thing done to the same prospect:
 * one not added, a place not proved, a report or a check-in not taken, holds everything; two changes to the same kind of thing stay
 * in order; a pack is never sent while a part of it is held up; and nothing
 * done to a pack goes ahead of sending it or taking it back.
 */
export const holds = (held: QueueKind, later: QueueKind) => held === 'add' || held === 'place' || held === 'report' || held === 'check-in' || later === 'send' || (held === later && held !== 'photo') || ((held === 'send' || held === 'back') && ['back', 'pack', 'photo', 'photo-off'].includes(later))

/**
 * What somebody's safety can hang on goes before everything else that waits
 * (#1108): twenty photos on a weak signal never hold up a report, a check-in or a check-out.
 * None of them needs anything else on the phone to have gone first.
 */
export const goesFirst = (kind: QueueKind) => kind === 'report' || kind === 'check-in' || kind === 'check-out'
/** 0 is a safety report: before all, and never waiting behind a day's most of the others */
const turn = (e: Queued) => e.kind === 'report' && e.send?.body?.kind === 'safety' ? 0 : goesFirst(e.kind) ? 1 : 2
/** The answer to these is all the phone keeps of the field (`FieldHome`) */
export const isField = (kind: QueueKind) => goesFirst(kind) || kind === 'report-photo'

/** Answers that mean "later", not "no": no signal to speak of, signed out, too many at once, or us being down */
export type Delivered = /** Taken, or nothing left to send */ 'done' | /** Refused, and kept for the scout to settle */ 'refused' | /** Not now: this one waits, the rest go on */ 'held' | /** The day's most of its kind: the rest of that kind wait too, everything else goes on */ 'full' | /** Nothing gets through */ 'stop'
/** We may be down: after this many in a row nothing more is tried this time */
const FAILS_IN_A_ROW = 3

/**
 * Sends what waits, in order but for what goes first, past what is held up. Something skipped holds
 * up what comes after it as well, so a pack sent and then taken back can't
 * arrive the wrong way round. A pack the server refused to take holds up
 * nothing: what is missing can then be added.
 */
export async function inOrder(waiting: Queued[], refused: Queued[], deliver: (e: Queued) => Promise<Delivered>): Promise<void> {
  const held: Queued[] = refused.filter(e => e.kind !== 'send')
  const full = new Set<QueueKind>()
  let failed = 0
  for (const e of [...waiting].sort((a, b) => turn(a) - turn(b))) {
    if ((full.has(e.kind) && turn(e)) || held.some(h => h.prospect === e.prospect && holds(h.kind, e.kind))) { held.push(e); continue }
    const went = await deliver(e)
    if (went === 'stop') return
    failed = went === 'held' ? failed + 1 : 0
    if (failed === FAILS_IN_A_ROW) return
    if (went === 'full') full.add(e.kind)
    if (went === 'held' || went === 'full' || (went === 'refused' && e.kind !== 'send')) held.push(e)
  }
}

export const isLater = (status: number) => status === 401 || status === 403 || status === 408 || status === 425 || status === 429 || status >= 500

export type ShownProspect = ProspectView & { waiting?: boolean }

/** The server's list with everything still on the phone done to it, so a scout always sees their own work */
export function withWaiting(list: ProspectView[], queue: Queued[]): ShownProspect[] {
  const out = new Map<string, ShownProspect>(list.map(p => [p.id, p]))
  const added: string[] = []
  for (const e of queue) {
    if (e.kind === 'add') {
      const b = e.send.body
      if (!out.has(b.id)) added.unshift(b.id)
      out.set(b.id, out.get(b.id) ?? { ...b, contactName: b.contactName ?? null, contactPhone: b.contactPhone ?? null, note: b.note ?? null, areaId: '', area: '', status: 'found', version: 0, updatedAt: e.at, visits: [], pack: null, photos: [] })
    }
    const p = out.get(e.prospect)
    if (!p) continue
    const next: ShownProspect = { ...p, waiting: true }
    if (e.kind === 'change') Object.assign(next, e.send.body.change)
    if (e.kind === 'visit' && !p.visits.some(v => v.id === e.send.body.id)) {
      const v: ProspectVisit = e.send.body
      next.visits = [v, ...p.visits]
      next.status = statusAfter(p.status, v.outcome)
    }
    if (e.kind === 'pack') next.pack = { ...(p.pack ?? emptyPack(p.category)), ...e.send.body.change }
    if (e.kind === 'photo' && !p.photos.some(x => x.id === e.send.photo.id)) next.photos = [...p.photos, e.send.photo]
    if (e.kind === 'photo-off') next.photos = p.photos.filter(x => x.id !== e.send.photo.id)
    if (e.kind === 'send') next.pack = { ...(p.pack ?? emptyPack(p.category)), status: 'submitted', submittedAt: e.at }
    if (e.kind === 'back' && p.pack) next.pack = { ...p.pack, status: 'draft', submittedAt: null }
    out.set(p.id, next)
  }
  return [...added.map(id => out.get(id)!), ...[...out.values()].filter(p => !added.includes(p.id))]
}

/** The starter place this settles, if any */
export const starterOf = (e: Doing & { prospect: string }): string | null =>
  e.kind === 'starter-gone' ? e.prospect : e.kind === 'add' || e.kind === 'place' ? e.send.body.starter ?? null : null

/** `unsent`: the server hasn't got it, and may answer with the one another scout proved first, so it can't be checked again yet */
export type WaitingPlace = OurPlaceView & { waiting?: boolean, unsent?: boolean }
/** What is left to check, and ours, with everything still on the phone done to them */
export function placesWithWaiting(starter: StarterView[], ours: OurPlaceView[], queue: Queued[]): { starter: StarterView[], ours: WaitingPlace[] } {
  const settled = new Set(queue.map(starterOf))
  const out = new Map<string, WaitingPlace>(ours.map(p => [p.id, p]))
  for (const e of queue) {
    if (e.kind !== 'place' && e.kind !== 'place-again') continue
    const was = out.get(e.prospect)
    if (!was && e.kind === 'place-again') continue
    const { use, name, lat, lng, provedAt } = e.send.body
    out.set(e.prospect, { id: e.prospect, areaId: was?.areaId ?? '', use: use as PlaceUse, name, lat, lng, provedAt, waiting: true, ...(e.kind === 'place' || was?.unsent ? { unsent: true } : {}) })
  }
  return { starter: starter.filter(s => !settled.has(s.id)), ours: [...out.values()] }
}

/** The field as the scout sees it (#1108), with what is still on the phone. `leaving`: the one we still have them out on, though they said since that they are back or staying longer: somebody is called when its time comes */
export interface FieldShown { checkIn: CheckInShown | null, leaving: CheckInShown | null, reports: ScoutReportView[] }
export function fieldWithWaiting(field: FieldHome | undefined, queue: Queued[]): FieldShown {
  let [checkIn, leaving]: [CheckInShown | null, CheckInShown | null] = [field?.checkIn ?? null, null]
  const reports = [...(field?.reports ?? [])]
  for (const e of queue) {
    if (e.kind === 'check-in') {
      const { id, going, at, backBy } = e.send.body
      // Checked in anew: we go by the one before until this one reaches us
      if (checkIn && !checkIn.waiting && checkIn.id !== id) leaving = checkIn
      checkIn = { id, going, at, backBy, ...(checkIn?.id === id ? {} : { waiting: true }) }
    }
    if (e.kind === 'check-out' && checkIn?.id === e.prospect) {
      // One we never heard of leaves nobody looking for them, unless they were out on another before it
      if (!checkIn.waiting) leaving = checkIn
      checkIn = null
    }
    if (e.kind === 'report' && !reports.some(r => r.id === e.send.body.id)) {
      const { id, kind, urgency, at } = e.send.body
      reports.unshift({ id, kind, urgency, at, state: 'waiting' })
    }
  }
  return { checkIn, leaving, reports }
}

/* ---- an answer in words, to show what clashed ---- */
const LABELS: Record<string, string> = { name: 'Name', category: 'What they offer', lat: 'Pin', lng: 'Pin', contactName: 'Who to ask for', contactPhone: 'Phone', note: 'Note', kind: 'What a guest buys', bookingMode: 'How it\'s booked', outing: 'Water or tour', rates: 'What they charge', included: 'What\'s included', days: 'Days', places: 'Places', noticeHours: 'Notice', meeting: 'Where guests meet', meetingNote: 'What to look for', gate: 'The way to their gate', words: 'In their own words' }
const lookup = (list: Record<string, string | { label: string }>, v: unknown) => { const x = list[String(v)]; return typeof x === 'string' ? x : x?.label }
export function answerWords(field: string, v: unknown, categories: ScoutCategory[] = FIRST_CATEGORIES): string {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return 'Nothing'
  if (field === 'category') return categoryName(String(v), categories)
  if (field === 'kind') return lookup(PACK_KINDS, v) ?? 'Something'
  if (field === 'bookingMode') return lookup(PACK_MODES, v) ?? 'Something'
  if (field === 'outing') return lookup(PACK_OUTINGS, v) ?? 'Something'
  if (field === 'rates') return (v as PackFields['rates']).map(r => `${r.label}: ${rateWords(r)}`).join('; ')
  if (field === 'included') return (v as string[]).join(', ')
  if (field === 'days') return packDayWords(v as number[])
  if (field === 'noticeHours') return noticeWords(v as number)
  if (field === 'meeting') return pinWords(v as Pin)
  if (field === 'gate') { const g = v as PackGate; return g.landmark ? `${g.place && g.place !== 'lane' ? g.place : 'by'} ${g.landmark}${g.side ? `, on the ${g.side}` : ''}` : 'Nothing' }
  return String(v)
}

/** A clash as rows to choose between: what they wrote, and what is there now */
export function clashRows(s: Stuck, categories?: ScoutCategory[]): Array<{ label: string, mine: string, now: string }> {
  if (!s.now || (s.entry.kind !== 'change' && s.entry.kind !== 'pack')) return []
  const change = s.entry.send.body.change as Record<string, unknown>
  const pin = 'lat' in s.now || 'lng' in s.now
  const rows = Object.keys(s.now).filter(k => k !== 'lat' && k !== 'lng').map(k => ({ label: LABELS[k] ?? k, mine: answerWords(k, change[k], categories), now: answerWords(k, s.now![k], categories) }))
  if (pin) rows.push({ label: 'Pin', mine: 'Where you put it', now: 'Somewhere else' })
  return rows
}

type Clashed = Queued & { kind: 'change' | 'pack' }
const clashed = (s: Stuck): s is Stuck & { entry: Clashed } => !!s.now && (s.entry.kind === 'change' || s.entry.kind === 'pack')
/** Theirs, over the answers that are there now */
export const overClash = (s: Stuck): Queued => clashed(s) ? { ...s.entry, send: { ...s.entry.send, body: { ...s.entry.send.body, was: { ...s.entry.send.body.was, ...s.now } } } } as Queued : s.entry
/** What they wrote but for the answers that clashed, which stay as they are now; null when that was all of it */
export function withoutClash(s: Stuck): Queued | null {
  if (!clashed(s)) return null
  // A pin is one answer in two halves
  const off = 'lat' in s.now! || 'lng' in s.now! ? [...Object.keys(s.now!), 'lat', 'lng'] : Object.keys(s.now!)
  const keep = (o: object) => Object.fromEntries(Object.entries(o).filter(([k]) => !off.includes(k)))
  const change = keep(s.entry.send.body.change)
  return Object.keys(change).length ? { ...s.entry, send: { ...s.entry.send, body: { change, was: keep(s.entry.send.body.was) } } } as Queued : null
}

const WHAT: Record<QueueKind, (name: string) => string> = {
  'add': n => `${n} wasn't added`, 'change': n => `Your change to ${n} wasn't saved`, 'visit': n => `Your visit to ${n} wasn't saved`, 'pack': n => `Your change to ${n}'s pack wasn't saved`,
  'photo': n => `A photo of ${n} wasn't saved`, 'photo-off': n => `A photo of ${n} wasn't taken off`, 'send': n => `${n}'s pack wasn't sent`, 'back': n => `${n}'s pack wasn't taken back`,
  'place': n => `${n} isn't on our map yet`, 'place-again': n => `Your check of ${n} wasn't saved`, 'starter-gone': n => `${n} wasn't taken off the list`,
  'report': n => `Your report wasn't sent: ${n}`, 'report-photo': () => 'The photo of your report wasn\'t sent', 'check-in': () => 'Your check-in wasn\'t taken, so nobody knows you are out', 'check-out': () => 'Your check-out wasn\'t taken'
}
export const stuckTitle = (e: Queued) => e.kind === 'visit' ? `${WHAT.visit(e.name)} (${VISIT_OUTCOMES[e.send.body.outcome].label.toLowerCase()})` : WHAT[e.kind](e.name)

/** A report's name while it waits: what it is about, never what was typed */
export const reportName = (kind: FieldReportInput['kind']) => REPORT_KINDS[kind].label.toLowerCase()

/** Only the answers that differ, as they are kept: what a form sends. Null when nothing does */
export function changedAnswers<T extends object>(now: T, next: Partial<T>, same: (a: unknown, b: unknown) => boolean): { change: Partial<T>, was: Partial<T> } | null {
  const keys = (Object.keys(next) as Array<keyof T>).filter(k => !same(now[k], next[k]))
  return keys.length ? { change: Object.fromEntries(keys.map(k => [k, next[k]])) as Partial<T>, was: Object.fromEntries(keys.map(k => [k, now[k]])) as Partial<T> } : null
}
