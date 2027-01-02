/**
 * What decides whether a place is on the guide, and what its words may say
 * (#1128, D514, D515). Pure, and the server's alone: pages need none of it.
 * Unit-tested in tests/unit/field/guide.test.ts.
 *
 * What a guest may read of a place that can't be booked is what is in
 * `GuideFacts`, and nothing else has a way in: `guideEntries()` in atlas.ts
 * gives these and never a contact, a rate, a pin or the way there.
 */
import { scrubContact } from '../../../concierge/shared/utils/concierge'
import { straightKm } from '../../../catalogue/shared/utils/nearYou'
import type { AtlasStage } from './atlas'
import { GUIDE_KINDS, GUIDE_MONTHS, GUIDE_TEXT, type GuideTown } from './guide'

export interface GuideFacts {
  /** The entry, and every report of it */
  id: string, ids: string[], prospectIds: string[]
  kind: string, stage: AtlasStage, areaId: string | null, town: GuideTown | null
  /** Nobody may sell it, or whoever may say yes said no */
  off: boolean
  /** A yes, with its day, from whoever may give it */
  consented: boolean
  /** The last time we tried it, it wasn't for us */
  turnedDown: boolean
  months: number[], days: number[], triedOn: string | null
  photosAllowed: boolean
  product: { slug: string, live: boolean } | null
}

/** Why a place can't be on the guide, said to staff; null when it can. Read each time a page is asked for, never kept */
export function guideBlock(f: Pick<GuideFacts, 'off' | 'consented' | 'turnedDown' | 'stage' | 'areaId' | 'kind' | 'prospectIds'>): string | null {
  if (f.off) return 'It isn\'t for sale, or whoever may say yes said no.'
  if (!f.consented) return 'There is no yes on file from whoever may give it. Put their answer under Who may say yes.'
  if (f.turnedDown) return 'We tried it and it isn\'t for us.'
  if (f.stage === 'heard') return 'It is only heard of. It needs a pin and a contact.'
  // Never from open data or a name alone (D486); one guests can book already is ours to show
  if (f.kind === 'stay' && !f.prospectIds.length && f.stage !== 'bookable') return 'It is somewhere to stay, and no scout has been there yet.'
  return f.areaId ? null : 'It is in no open area.'
}

/* ---- where, without saying where ---- */

/** Further than this from any town we know, only the area is said */
const TOWN_KM = 8
/** The nearest town we know: the nearest thing to a place a page ever says before it can be booked */
export const townNear = <T extends GuideTown>(at: { lat: number, lng: number }, towns: T[], km = TOWN_KM): T | null =>
  towns.map(t => ({ t, d: straightKm(at, t) })).filter(x => x.d <= km).sort((a, b) => a.d - b.d)[0]?.t ?? null
/** The town an area is asked about by: its biggest, then the nearest its middle */
export const townOfArea = <T extends GuideTown & { rank: number }>(area: { lat: number, lng: number, radiusMetres: number }, towns: T[]): T | null =>
  towns.map(t => ({ t, d: straightKm(area, t) })).filter(x => x.d <= area.radiusMetres / 1000 + 3).sort((a, b) => a.t.rank - b.t.rank || a.d - b.d)[0]?.t ?? null

/** An address made of words: "Night fishing with lamps" → night-fishing-with-lamps */
export const guideSlug = (words: string) => words.normalize('NFD').replace(/\p{M}/gu, '').replace(/['’]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '')
/** Addresses under /guide that aren't places */
export const GUIDE_TAKEN = ['in']
/** The first of these that is free: guide, guide-2, guide-3 */
export function freeSlug(words: string, taken: Iterable<string>, otherwise = 'place'): string {
  const all = new Set([...taken, ...GUIDE_TAKEN])
  const base = guideSlug(words) || otherwise
  for (let n = 1; ; n++) { const s = n === 1 ? base : `${base}-${n}`; if (!all.has(s)) return s }
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const listed = (words: string[]) => words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0] ?? ''

/** "November to March, on Fridays and Saturdays"; null when neither is known */
export function guideWhen(months: number[], days: number[]): string | null {
  const start = months.find(m => !months.includes(m === 1 ? 12 : m - 1))
  const run = start === undefined ? [] : months.map((_, i) => (start - 1 + i) % 12 + 1)
  const season = !months.length ? null
    : months.length === 12 ? 'All year'
      : months.length > 2 && run.every(m => months.includes(m)) ? `${GUIDE_MONTHS[run[0]! - 1]} to ${GUIDE_MONTHS[run.at(-1)! - 1]}`
        : listed(months.map(m => GUIDE_MONTHS[m - 1]!))
  // A week is read from Monday
  const week = [...days].sort((a, b) => (a + 6) % 7 - (b + 6) % 7)
  const on = !week.length ? null
    : week.length === 7 ? 'every day'
      : week.length === 6 ? `every day but ${DAYS[[0, 1, 2, 3, 4, 5, 6].find(d => !week.includes(d))!]}`
        : `on ${listed(week.map(d => `${DAYS[d]}s`))}`
  return season && on ? `${season}, ${on}` : season ?? (on && on[0]!.toUpperCase() + on.slice(1))
}

/** A kind somebody added goes by its own name */
export const guideKindName = (key: string, name: string) => GUIDE_KINDS[key]?.name ?? name

/* ---- words written for guests ---- */

export interface GuideWords { title: string, lead: string, story: string, howLong: string | null, photoId: string | null, photoAlt: string | null }
const one = (v: string | null | undefined) => (v ?? '').replace(/\s+/g, ' ').trim()
const lines = (v: string | null | undefined) => (v ?? '').replace(/\r/g, '').split(/\n+/).map(l => l.replace(/[^\S\n]+/g, ' ').trim()).filter(Boolean).join('\n')
/** Money however it is typed, and a pin or a link: what a page must never give away (D515). What a person means can't be read here, so whoever publishes reads it too */
const TENS = '(?:ten|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)'
const MONEY = new RegExp([
  'gh[₵¢s]', '₵', '\\b(?:ghc|ghs|usd|gbp|eur|cedis|pesewas|dollars|euros|bucks|quid)\\b', '[$£€]\\s*\\d',
  `\\b(?:\\d+|${TENS})\\s*(?:dollar|cedi|pounds?(?! of))\\b`, '\\b(?:price|costs?|fee)\\b[^\\d.]{0,15}\\d', '\\b(?:pay|charge)s?\\s+(?:(?:about|only|just|them|him|her)\\s+)?\\d',
  `\\b(?:\\d+|${TENS})\\s*(?:a|an|per|each)\\s+(?:head|person|adult|child|guest)\\b`
].join('|'), 'i')
const PIN = /-?\d{1,2}\.\d{3,}\s*(?:°\s*)?[nsew]?\s*[,\s]\s*-?\d{1,3}\.\d{3,}|\d\s*°\s*\d|\b[2-9CFGHJMPQRVWX]{4,8}\+[2-9CFGHJMPQRVWX]{2,3}\b|\b[A-Z]{2}-?\d{3,4}-\d{4}\b/i
const LINK = /https?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|net|org|gh|io|me|app|link|ly|co|info|biz|site|shop|africa|page|gl)\b|(?:^|\s)@\w{3,}|\b(?:instagram|facebook|tiktok|whatsapp|snapchat|telegram|google|gmail|yahoo|hotmail|outlook)\b/i
/** Turns and landmarks: the way there, which a page never gives (D515) */
const WAY = /\b(?:turn|bear|branch) (?:left|right)\b|\b(?:first|second|third) (?:left|right)\b|\b(?:first|second|third|next|last) (?:junction|turning|roundabout)\b|\b(?:opposite|behind|beside|next to|past|after) the (?:[\w']+ ){0,2}(?:station|junction|roundabout|barrier|toll booth)\b/i
/** A number said in words, one figure at a time */
const SPELT = /\b(?:(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|double)[\s,-]+){7,}/i

/** The words as they are kept, or the first thing to put right */
export function checkGuideWords(w: GuideWords): { words: GuideWords } | { problem: string } {
  const words: GuideWords = { title: one(w.title), lead: one(w.lead), story: lines(w.story), howLong: one(w.howLong) || null, photoId: w.photoId || null, photoAlt: one(w.photoAlt) || null }
  if (words.title.length < 3) return { problem: 'Give it a title.' }
  if (words.lead.length < 20) return { problem: 'Say what it is in a sentence.' }
  if (words.story.length < 40) return { problem: 'Say what happens there.' }
  const said = { title: 'the title', lead: 'the sentence', story: 'what happens', howLong: 'how long', photoAlt: 'what the photo shows' } as const
  for (const [key, what] of Object.entries(said) as Array<[keyof typeof said, string]>) {
    const v = words[key]
    if (!v) continue
    if (v.length > GUIDE_TEXT[key]) return { problem: `Keep ${what} under ${GUIDE_TEXT[key]} characters.` }
    if (scrubContact(v).text !== v || SPELT.test(`${v} `)) return { problem: `Take the number or email out of ${what}. Nobody may reach them without us.` }
    if (MONEY.test(v)) return { problem: `Take the price out of ${what}. Its booking page says it once it is on sale.` }
    if (PIN.test(v) || LINK.test(v)) return { problem: `Take the link or the pin out of ${what}.` }
    if (WAY.test(v)) return { problem: `Take the way there out of ${what}. Its page says the nearest town, and the rest once it can be booked.` }
  }
  if (words.photoId && !words.photoAlt) return { problem: 'Say what the photo shows, for who can\'t see it.' }
  return { words: { ...words, photoAlt: words.photoId ? words.photoAlt : null } }
}

/** Said before a name, and not one */
const TITLES = new Set(['madam', 'mister', 'auntie', 'aunty', 'uncle', 'nana', 'chief', 'mama', 'papa', 'sister', 'brother', 'miss', 'captain', 'master', 'togbe', 'owner', 'boss'])
const wordsOf = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]s\b/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean)
/** Whether some words name one of these people: all of a name, a part of four letters or more, or a short one written as a name (Yaw, Esi) */
export function namesSomebody(text: string, people: Array<string | null | undefined>): boolean {
  const said = ` ${wordsOf(text).join(' ')} `
  return people.some((p) => {
    const name = wordsOf(p ?? '')
    const asName = (w: string) => new RegExp(`(?<!\\p{L})${w[0]!.toUpperCase()}${w.slice(1)}(?!\\p{L})`, 'u').test(text)
    return [name.join(' '), ...name.filter(w => w.length > 3)].some(w => w.length > 2 && !TITLES.has(w) && said.includes(` ${w} `)) || name.some(w => w.length === 3 && !TITLES.has(w) && asName(w))
  })
}
