/**
 * Sponsors of hunts (#1114, D518). Pure: the words and logo a sponsor may
 * have, where its name may go, and the counts it gets afterwards. Unit-tested
 * in tests/unit/trails/sponsor.test.ts.
 */
import { BRAND_START, brandProblems, tidyBrand } from '../../../themes/shared/utils/hostBrand'

export const SPONSOR_KINDS = { brand: 'A brand', mall: 'A mall', assembly: 'A district assembly', other: 'Someone else' } as const
export type SponsorKind = keyof typeof SPONSOR_KINDS

/**
 * The places a sponsor's name can go, and there are no others: never a
 * receipt, a ticket holder's message, the safety lines or a marshal's card.
 * One that isn't `ready` waits for its screen (D33) and is refused.
 */
export const SPONSOR_PLACES = [
  { key: 'cards', label: 'The cards the teams look for', help: 'Under each word, on the printed cards.', ready: true },
  { key: 'page', label: 'The hunt\'s own page', help: 'Under its name, before anyone buys. Only for a hunt by the ticket.', ready: true },
  { key: 'lobby', label: 'The lobby', help: 'Under the hunt\'s name, before the start.', ready: true },
  { key: 'result', label: 'The result', help: 'Under who won, at the end.', ready: true }
] as const
export type SponsorPlace = typeof SPONSOR_PLACES[number]['key']
const READY = new Set<string>(SPONSOR_PLACES.filter(p => p.ready).map(p => p.key))

export interface SponsorInput { kind: string, name: string, line?: string | null, logoUrl?: string | null }
export interface SponsorProblem { field: 'kind' | 'name' | 'line' | 'logoUrl', message: string }

const oneLine = (v: unknown) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''
export const tidySponsor = (s: SponsorInput) => ({ kind: oneLine(s.kind), name: oneLine(s.name), line: oneLine(s.line) || null, logoUrl: oneLine(s.logoUrl) || null })
export type TidySponsor = ReturnType<typeof tidySponsor>

/** Words on a hunt are a name and a line, not an advert to follow: no address, no number to ring, nothing that isn't text */
const LINK = /https?:|www\.|@|\b[\p{L}\d-]+\.(?:com|org|net|gh|co|io|shop|store|africa|info|biz|ly|me)\b/iu
const NUMBER = /\d(?:[\s().-]{0,3}\d){6,}/
const PLAIN = /^[\p{L}\p{N}][\p{L}\p{N}\p{M} '’&!?.,:()+/%-]*$/u

/**
 * What is wrong with a tidied sponsor, in words; empty when it can be saved,
 * and so be switched on. The name and the logo go through the very checks a
 * host's brand does (`brandProblems()`, D304), with the site's own colours,
 * since a sponsor has none here. Then ours, for words strangers read.
 */
export function sponsorProblems(s: TidySponsor): SponsorProblem[] {
  const out: SponsorProblem[] = []
  if (!Object.hasOwn(SPONSOR_KINDS, s.kind)) out.push({ field: 'kind', message: 'Say what the sponsor is' })
  if (s.name.length < 2 || s.name.length > 60) out.push({ field: 'name', message: 'A name of 2 to 60 characters' })
  if (s.line && s.line.length > 80) out.push({ field: 'line', message: 'A line of at most 80 characters' })
  for (const [field, v] of [['name', s.name], ['line', s.line]] as const) {
    if (!v) continue
    if (LINK.test(v)) out.push({ field, message: `No web or email address in the ${field}` })
    else if (NUMBER.test(v)) out.push({ field, message: `No phone number in the ${field}` })
    else if (!PLAIN.test(v)) out.push({ field, message: `Only letters, numbers and plain punctuation in the ${field}` })
  }
  for (const p of brandProblems(tidyBrand({ ...BRAND_START, logoUrl: s.logoUrl, billingName: s.name }))) out.push({ field: p.field === 'logoUrl' ? 'logoUrl' : 'name', message: p.message })
  // One thing to put right at a time in each box
  return out.filter((p, i) => out.findIndex(x => x.field === p.field) === i)
}

/** The places asked for, in our order; null when one isn't a place, or waits for its screen */
export function cleanPlaces(raw: unknown): SponsorPlace[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.some(p => typeof p !== 'string' || !READY.has(p))) return null
  return SPONSOR_PLACES.filter(p => raw.includes(p.key)).map(p => p.key)
}

/**
 * A product's name is on its bookings, invoices and messages, so a sponsor in
 * it would be on all of them. Whole words, however they are typed.
 */
export function namesSponsor(text: string, sponsor: string): boolean {
  const plain = (s: string) => ` ${s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `
  return plain(sponsor).trim().length > 0 && plain(text).includes(plain(sponsor))
}

/** What a player is shown, and all of it */
export interface SponsorMark { name: string, line: string | null, logo: string | null }
/** The sponsor on one place, or nothing: the switch is on, the sponsor is on, and that place was chosen */
export const sponsorOn = (place: SponsorPlace, s: { enabled: boolean, places: SponsorPlace[], name: string, line: string | null, logoUrl: string | null } | null, open: boolean): SponsorMark | null =>
  s && open && s.enabled && s.places.includes(place) ? { name: s.name, line: s.line, logo: s.logoUrl } : null

/**
 * The same on a page a guest opens. Its logo only from our own address: a
 * link would give the sponsor's server each player's IP address (D518).
 */
export const guestMark = (m: SponsorMark | null): SponsorMark | null => m && { name: m.name, line: m.line, logo: m.logo?.startsWith('/media/') ? m.logo : null }

/* ----- The report ----- */

/** Under this many players a count can be a person */
export const REPORT_FLOOR = 3
/**
 * Counts and nothing else. `players`, `finishers`: null when too few played
 * to say (`few`). `clips`: null when the hunt is from before they were counted
 * (#1337); it is never written as 0.
 */
export interface SponsorReport { held: boolean, few: boolean, players: number | null, /** Null, with players known: so few finished, or so few didn't, that it would say who */ finishers: number | null, clips: number | null }

/** From the hunt's teams: how many people in each said yes and could play, and how many treasures it found */
export function sponsorReport(h: { calledOff: boolean, treasures: number, teams: Array<{ players: number, finds: number }>, clips: number | null }, rules: { finishPercent: number, reportFrom: number }): SponsorReport {
  if (h.calledOff) return { held: false, few: false, players: null, finishers: null, clips: null }
  const players = h.teams.reduce((n, t) => n + t.players, 0)
  if (players < Math.max(REPORT_FLOOR, rules.reportFrom)) return { held: true, few: true, players: null, finishers: null, clips: null }
  const need = Math.max(1, Math.ceil(h.treasures * rules.finishPercent / 100))
  const finishers = h.teams.filter(t => t.finds >= need).reduce((n, t) => n + t.players, 0)
  // One or two on either side can be picked out by anyone who was there
  const tells = [finishers, players - finishers].some(n => n > 0 && n < REPORT_FLOOR)
  return { held: true, few: false, players, finishers: tells ? null : finishers, clips: h.clips }
}

/** The report with its clips as they stand now: people share them after the hunt too, so that count alone keeps going. Nothing where nothing is given */
export const withClips = (r: SponsorReport | null, clips: number | null): SponsorReport | null => r && r.held && !r.few ? { ...r, clips } : r

/**
 * The report as it is sent on: counts, in words, under the day alone. A hunt's
 * own title is somebody's words ("Ama's 40th") and stays with us.
 */
export function reportWords(day: string, r: SponsorReport): string[] {
  const head = `The hunt you sponsored, ${day}`
  if (!r.held) return [head, 'It was called off, so there is nothing to count.']
  if (r.few) return [head, 'Too few people played to give numbers without saying who they were.']
  return [head, `Players: ${r.players}`, `Finished it: ${r.finishers ?? 'not given, since the number would say who'}`, r.clips == null ? 'Clips shared: not counted' : `Clips shared: ${r.clips}`]
}
