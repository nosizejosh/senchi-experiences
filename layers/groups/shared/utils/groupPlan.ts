/**
 * Shared trip plans (#99, D160): what the group page and the server agree on.
 * Pure functions only, so the rules (codes, names, what settling a question
 * does to the plan, how votes are counted) are unit-tested in one place.
 */
import { noteProblem } from '../../../booking/shared/utils/notes'

/** A group link's code: 12 of these 31 letters and digits (no 0, 1, i, l or o) */
export const GROUP_CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
export const GROUP_CODE = /^[a-hjkmnp-z2-9]{12}$/

/** How often an open group page asks whether anything changed (D160) */
export const GROUP_POLL_MS = 15_000

/** Where the member's token is kept on the phone, one per group */
export const groupTokenKey = (code: string) => `senchi:group:${code}`
/** The header that carries it; never a cookie (D59: guest pages set none) */
export const GROUP_MEMBER_HEADER = 'x-group-member'

/** A first name as the group sees it: trimmed, single spaces, 1–30 characters, no digits or links */
export function cleanFirstName(raw: unknown): string | null {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim()
  if (s.length < 1 || s.length > 30) return null
  if (/[\d@<>/\\:]/.test(s)) return null
  return s
}

/** A wish for the host, as the planner keeps it (#175) */
export interface PlanWish { at: string, text: string }

/** As many as the planner keeps */
const WISHES = 10
/**
 * The wishes sent with a shared plan (#868, D377): at most 10, each up to 200
 * characters, for a gap in the day (HH:MM) or the whole trip. One holding a
 * card or ID number is left out, as from the note they become (D147, D354).
 */
export function cleanWishes(raw: unknown): PlanWish[] {
  if (!Array.isArray(raw)) return []
  const out: PlanWish[] = []
  for (const w of raw.slice(0, 5 * WISHES) as Array<Partial<PlanWish> | null>) {
    if (out.length === WISHES) break
    const text = typeof w?.text === 'string' ? w.text.slice(0, 1000).replace(/\s+/g, ' ').trim().slice(0, 200) : ''
    const at = typeof w?.at === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(w.at) ? w.at : ''
    if (text && !noteProblem(text) && !out.some(o => sameWish(o, { at, text }))) out.push({ at, text })
  }
  return out
}
const sameWish = (a: PlanWish, b: PlanWish) => a.at === b.at && a.text === b.text

/** What an organiser changed: sent instead of their whole list, so a page opened a while ago never undoes what someone else wrote or took back */
export interface WishChange { add: PlanWish[], remove: PlanWish[] }
/** The change from the wishes a page opened with to what it has now; undefined when nothing changed */
export function wishChange(was: PlanWish[], now: PlanWish[]): WishChange | undefined {
  const pick = ({ at, text }: PlanWish) => ({ at, text })
  const add = now.filter(n => !was.some(w => sameWish(w, n))).map(pick)
  const remove = was.filter(w => !now.some(n => sameWish(w, n))).map(pick)
  return add.length || remove.length ? { add, remove } : undefined
}
/** The plan's wishes with a change made, each still its writer's (`by`), in the day's order; null when none are left */
export function changeWishes(stored: Array<PlanWish & { by: string | null }> | null, raw: unknown, by: string): Array<PlanWish & { by: string | null }> | null {
  const { add, remove } = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof WishChange, unknown>>
  const gone = cleanWishes(remove)
  const kept = (stored ?? []).filter(w => !gone.some(g => sameWish(g, w)))
  const added = cleanWishes(add).filter(a => !kept.some(k => sameWish(k, a))).map(w => ({ ...w, by }))
  const all = [...kept, ...added].sort((a, b) => a.at.localeCompare(b.at)).slice(0, WISHES)
  return all.length ? all : null
}

/** A wish as one line, as the host reads it: "15:00 A nap" */
export const wishLine = (w: PlanWish) => w.at ? `${w.at} ${w.text}` : w.text

export type GroupQuestionKind = 'time' | 'swap' | 'keep'

export interface GroupStop { product: string, label: string, at?: string, day?: number, guests?: number, auto?: boolean, planned?: number | null }
export interface GroupPlanShape { theme: string, name?: string, date: string, guests: number, nights?: number, stops: GroupStop[] }
export interface GroupOptionShape { id: string, label: string, at?: string, product?: string }

/**
 * The options an organiser may ask about one stop (D160):
 * - time: 2–4 different times (HH:MM) for the stop;
 * - swap: 2–4 different products, the stop's own among them, each in the stop's place;
 * - keep: keep it or skip it (always exactly those two).
 * Returns the options with ids, or an error a person can read.
 */
export function buildOptions(kind: GroupQuestionKind, stop: GroupStop, input: { times?: string[], products?: Array<{ slug: string, label: string }> }): { options: GroupOptionShape[] } | { error: string } {
  if (kind === 'keep') {
    return { options: [{ id: 'keep', label: `Keep ${stop.label}` }, { id: 'skip', label: `Skip ${stop.label}` }] }
  }
  if (kind === 'time') {
    const times = [...new Set((input.times ?? []).filter(t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)))].sort()
    if (times.length < 2 || times.length > 4) return { error: 'Give 2 to 4 different times, like 10:00 and 14:00.' }
    return { options: times.map(t => ({ id: `t${t.replace(':', '')}`, label: t, at: t })) }
  }
  const seen = new Set<string>()
  const products = (input.products ?? []).filter(p => /^[a-z0-9-]{2,80}$/.test(p.slug) && !seen.has(p.slug) && seen.add(p.slug))
  if (!products.some(p => p.slug === stop.product)) products.unshift({ slug: stop.product, label: stop.label })
  if (products.length < 2 || products.length > 4) return { error: 'Pick 1 to 3 other things to put up against this stop.' }
  return { options: products.map(p => ({ id: `p-${p.slug}`, label: p.label.slice(0, 80), product: p.slug })) }
}

/**
 * What settling a question does to the plan: a time sets the stop's time,
 * a swap puts the chosen product in the stop's place (same day and time),
 * skip takes the stop out, keep leaves it. Returns a new plan; the stop
 * no longer in the plan, or another product already on the day, is an error.
 */
export function settlePlan(plan: GroupPlanShape, q: { stop: string, kind: GroupQuestionKind, options: GroupOptionShape[] }, optionId: string): { plan: GroupPlanShape } | { error: string } {
  const i = plan.stops.findIndex(s => s.product === q.stop)
  if (i < 0) return { error: 'That stop is no longer in the plan.' }
  const o = q.options.find(x => x.id === optionId)
  if (!o) return { error: 'That isn\'t one of the options.' }
  const stops = plan.stops.map(s => ({ ...s }))
  const s = stops[i]!
  if (q.kind === 'time' && o.at) s.at = o.at
  else if (q.kind === 'swap' && o.product && o.product !== s.product) {
    if (stops.some(x => x.product === o.product)) return { error: `${o.label} is already in the plan.` }
    stops[i] = { product: o.product, label: o.label, ...(s.at ? { at: s.at } : {}), ...(s.day ? { day: s.day } : {}), ...(s.guests ? { guests: s.guests } : {}) }
  }
  else if (q.kind === 'keep' && o.id === 'skip') {
    if (stops.length === 1) return { error: 'This is the only stop, so it can\'t be skipped.' }
    stops.splice(i, 1)
  }
  return { plan: { ...plan, stops } }
}

/** Votes counted per option; `either` counts for none and is shown on its own */
export function tally(options: GroupOptionShape[], votes: Array<{ option: string }>): { counts: Record<string, number>, either: number, leading: string | null } {
  const counts: Record<string, number> = Object.fromEntries(options.map(o => [o.id, 0]))
  let either = 0
  for (const v of votes) {
    if (v.option === 'either') either++
    else if (v.option in counts) counts[v.option]!++
  }
  const top = Math.max(0, ...Object.values(counts))
  const leaders = Object.keys(counts).filter(k => counts[k] === top)
  return { counts, either, leading: top > 0 && leaders.length === 1 ? leaders[0]! : null }
}

/** A question is open until it is settled, withdrawn or past its closing time */
export const questionOpen = (q: { settledOption: string | null, withdrawn: boolean, closesAt: string | null }, now = Date.now()) =>
  !q.settledOption && !q.withdrawn && (!q.closesAt || Date.parse(q.closesAt) > now)

/** The words a question asks, from its kind and its stop */
export function questionPrompt(kind: GroupQuestionKind, label: string): string {
  if (kind === 'time') return `${label}: what time?`
  if (kind === 'swap') return `${label}, or something else?`
  return `${label}: keep it or skip it?`
}

/** Initials for a face: the first letter, or two for names that share it in the group */
export function faceLetters(name: string, all: string[]): string {
  const first = name.trim().charAt(0).toUpperCase() || '?'
  const clash = all.filter(n => n.trim().charAt(0).toUpperCase() === first).length > 1
  return clash ? name.trim().slice(0, 2).replace(/^./, c => c.toUpperCase()) : first
}
