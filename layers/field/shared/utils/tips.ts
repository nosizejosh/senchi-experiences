/**
 * Spotters' tips (#1110, D507 to D509), pure and unit-tested in
 * tests/unit/field/tips.test.ts: what a WhatsApp message says about a tip,
 * the words we answer with, what each answer earns, and which rewards may go.
 */
import { scrubContact } from '../../../concierge/shared/utils/concierge'
import { normalisePhone } from '../../../themes/shared/utils/contact'
import type { AtlasStage } from './atlas'

/* ---- what they write ---- */

export type TipWords =
  | { is: 'tip', name: string, phone: string | null }
  /** TIP alone, or with nothing in it that is a name */
  | { is: 'how' }
  | { is: 'mine' }
  /** FOUND BY Ama; null takes the credit off again */
  | { is: 'credit', name: string | null }

const PHONE = /(?:\+|\b00)?\(?\d[\d\s().-]{6,}\d/g
/** The first phone number in some words, as we keep them */
export function phoneIn(text: string): string | null {
  // "house 12. 024 000 0616" is one run of digits: what comes before the phone is dropped a piece at a time
  for (const run of text.match(PHONE) ?? []) {
    const pieces = run.split(/(?<=\s)/)
    for (let i = 0; i < pieces.length; i++) { const p = normalisePhone(pieces.slice(i).join('')); if (p) return p }
  }
  return null
}
/**
 * The place's name and nothing after it: what follows a comma, a stop or a
 * bracket is about somebody ("Esi's kente, she is a widow at house 12"), and
 * a tip keeps no more of a business than its name and a phone (D507). Words
 * run on without one ("Esi's kente she is a widow") can't be told from a name
 * here: whoever answers cuts them, and the length holds them short.
 */
export function tipName(text: string): string {
  const bare = scrubContact(text.replace(PHONE, ' ')).text.replace(/\[(?:email|code|number) removed\]/g, ' ').replace(/https?:\/\/\S+/g, ' ')
  const first = bare.split(/[,;:\n([]|(?<=\w{4})[.!](?=\s|$)|\s[-–—]\s/).map(p => p.replace(/\s+/g, ' ').trim()).find(p => /\p{L}{2}/u.test(p)) ?? ''
  return first.slice(0, TIP_NAME_MOST).replace(/[\s.!]+$/, '')
}
/** Longer than any place's name we have */
export const TIP_NAME_MOST = 60
/** What a message is about, when it is about tips. "Tip the driver?" is a question, not a tip */
export function readTipWords(text: string | null | undefined): TipWords | null {
  const t = (text ?? '').trim()
  if (/^my\s+tips?\W*$/i.test(t)) return { is: 'mine' }
  const credit = /^found\s+by\b[\s:-]*(.*)$/is.exec(t)
  if (credit) {
    const name = tipName(credit[1]!).slice(0, CREDIT_MAX).trim()
    return { is: 'credit', name: !name || /^(?:nobody|no\s?one|off|no)$/i.test(name) ? null : name }
  }
  // "Tip-top", "Tip please confirm" and "Tip the driver?" are said to us, not a place
  const m = /^tip(?:\s*[:,.!]|\s|$)[\s:,.!-]*(.*)$/is.exec(t)
  if (!m || /\?\s*$/.test(t) || /^(?:please|pls|for|to|is|are|was|your|you|me|us|money|included|the (?:driver|guide|boat ?man|cook|staff))\b/i.test(m[1]!)) return null
  const name = tipName(m[1]!)
  return name ? { is: 'tip', name, phone: phoneIn(m[1]!) } : { is: 'how' }
}
/** "Found by" has room for a first name or two */
export const CREDIT_MAX = 40
/** That is all they have */
export const isDone = (text: string) => /^(?:done|no|none|nope|that'?s all|finished|i don'?t(?: have(?: one| it)?| know)?)\W*$/i.test(text.trim())

/** A tapped kind, with the tip it is for */
export const kindTap = (tipId: string, key: string) => `tip-kind:${tipId}:${key}`
export function readKindTap(payload: string | null | undefined): { tipId: string, key: string } | null {
  const m = /^tip-kind:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}):([a-z][a-z0-9-]{1,39})$/.exec(payload ?? '')
  return m ? { tipId: m[1]!, key: m[2]! } : null
}

/* ---- where a tip is ---- */

export const TIP_ASKS = ['kind', 'place', 'contact'] as const
export type TipAsk = typeof TIP_ASKS[number]
/** What to ask next: what it is, then where, then who. A pin or a photo is enough for where */
export const nextAsk = (t: { category: string | null, hasPin: boolean, hasPhoto: boolean, hasPhone: boolean }, asked: TipAsk | null): TipAsk | null => {
  if (!t.category) return 'kind'
  const after = asked ? TIP_ASKS.indexOf(asked) : -1
  if (!t.hasPin && !t.hasPhoto && after < 1) return 'place'
  return !t.hasPhone && after < 2 ? 'contact' : null
}

export const TIP_VERDICTS = {
  new: { label: 'New to us', does: 'It goes into the atlas with its pin and its phone, and the reward for a new one is earned.', bad: false },
  duplicate: { label: 'We knew it already', does: 'It is put with the entry you choose. Nothing is earned, and it counts against the spotter.', bad: true },
  wrong: { label: 'Not there, or made up', does: 'It leaves the atlas. Nothing is earned, and it counts against the spotter.', bad: true },
  own: { label: 'Their own business', does: 'It stays in the atlas, since it is there. Nothing is earned, and it counts against the spotter.', bad: true }
} as const
export type TipVerdict = keyof typeof TIP_VERDICTS
export const TIP_VERDICT_KEYS = Object.keys(TIP_VERDICTS) as TipVerdict[]
export const isBad = (v: TipVerdict) => TIP_VERDICTS[v].bad

const DAY = 86_400_000
/** Whole days from one day to another: in on Monday and answered on Tuesday is 1 */
export const tipDays = (from: string, to: string) => Math.max(0, Math.round((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / DAY))

/** Days after a tip comes late in which its spotter is told so: later, or when it is switched on with old ones waiting, nothing goes (#1375) */
export const LATE_NEWS_DAYS = 3
/** Is a tip that came on `day` late by R24's limit, and only just? */
export function isLateNews(day: string, today: string, limit: number): boolean {
  const over = tipDays(day, today) - limit
  return over > 0 && over <= LATE_NEWS_DAYS
}
/** The places a late message is about, as one line: the first by its name, the others counted */
export const latePlaces = (names: string[]) => names.length > 1 ? `${names[0]} and ${names.length - 1} more you told us of that day` : names[0]!

/** Where a tip stands, as its spotter reads it: never who judged it, a note or a rate */
export function tipStands(t: { verdict: TipVerdict | null, stage: AtlasStage | null }): string {
  if (!t.verdict) return 'we\'re checking it'
  if (t.verdict === 'duplicate') return 'we knew it already'
  if (t.verdict === 'wrong') return 'we couldn\'t find it'
  if (t.verdict === 'own') return 'it is your own, so it earns nothing'
  return t.stage === 'bookable' ? 'guests can book it' : t.stage === 'tried' ? 'new to us, and we\'ve tried it' : 'new to us, and we\'re working on it'
}

/* ---- what a tip earns ---- */

export const TIP_EARNS = { new: 'New to us', live: 'Guests can book it', booked: 'Its first booking is done', partner: 'A partner brought it' } as const
export type TipEarns = keyof typeof TIP_EARNS
export interface TipOutcome { /** Guests can book it, by a product made since the tip came in */ live: boolean, /** A trip with it is over and the money stayed */ booked: boolean, /** Its business passed our call, as a scout's fee asks */ verified: boolean }
/** What a tip answered "new" has earned so far. A partner earns the scout's fee in place of the first two, when the other one passed our call */
export function tipEarned(byPartner: boolean, o: TipOutcome): TipEarns[] {
  return byPartner
    ? [...(o.verified ? ['partner' as const] : []), ...(o.booked ? ['booked' as const] : [])]
    : ['new', ...(o.live ? ['live' as const] : []), ...(o.booked ? ['booked' as const] : [])]
}

/** The bad ones among a spotter's answered tips; null while none is answered */
export const badShareBp = (judged: number, bad: number): number | null => judged > 0 ? Math.round(bad * 10_000 / judged) : null
/** Over the limit holds their rewards (R25); at it doesn't */
export const isHeld = (judged: number, bad: number, maxPercent: number) => (badShareBp(judged, bad) ?? 0) > maxPercent * 100

export type TipWait = 'share' | 'month' | 'person' | 'size'
export const TIP_WAITS: Record<TipWait, { office: string, spotter: string }> = {
  share: { office: 'Too many of their tips were bad', spotter: 'it waits while we look at your other tips' },
  month: { office: 'This month\'s rewards are used up', spotter: 'it comes next month' },
  person: { office: 'They\'ve had the most one person may in a month', spotter: 'it comes next month' },
  size: { office: 'It is more than the most for a month, so it never fits: raise that here, or for one person in rule R25', spotter: 'we\'re looking at how to give it to you' }
}

export interface WaitingReward { id: string, spotterId: string, amountPesewas: number, /** Over R25's share */ held: boolean }
/**
 * Which waiting rewards may go now, oldest first, and why each other waits.
 * Whole or not at all. Once one doesn't fit the month, no later one passes
 * it, or a small one would always take what a large one waits for. One larger
 * than the most itself can never fit: it stands aside and says so.
 */
export function shareTips(waiting: WaitingReward[], given: { all: number, by: Map<string, number> }, caps: { month: number, /** Null: nobody has set one (R25) */ person: number | null }): Map<string, TipWait | null> {
  const out = new Map<string, TipWait | null>()
  const by = new Map(given.by)
  let all = given.all
  let full = false
  for (const r of waiting) {
    const mine = by.get(r.spotterId) ?? 0
    const wait: TipWait | null = r.held ? 'share'
      : r.amountPesewas > caps.month || (caps.person != null && r.amountPesewas > caps.person) ? 'size'
      : caps.person != null && mine + r.amountPesewas > caps.person ? 'person'
        : full || all + r.amountPesewas > caps.month ? 'month' : null
    if (wait === 'month') full = true
    if (!wait) { all += r.amountPesewas; by.set(r.spotterId, mine + r.amountPesewas) }
    out.set(r.id, wait)
  }
  return out
}

/* ---- the words ---- */

const cedis = (p: number) => `GHS ${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: p % 100 ? 2 : 0 })}`
export { cedis as tipCedis }
export type TipSay = 'how' | 'mine' | 'credit' | 'too_many' | 'ask' | 'photo_no'

/** What one more thing would help, after what we have so far */
export function askWords(ask: TipAsk | null, name: string, days: number | null, first: boolean): string {
  const got = first ? `Thank you. We've written down "${name}". ` : 'Got it, thank you. '
  if (ask === 'kind') return `${got}What is it?`
  if (ask === 'place') return `${got}Where is it? Share its location (tap the paperclip, then Location), or send a photo of the place. If you can't, reply DONE.`
  if (ask === 'contact') return `${got}Do you have the business's phone number? Send it here, or reply DONE. We'll tell them somebody told us about them, not who.`
  return `${first ? got : ''}That's all we need for "${name}". ${days == null ? 'We\'ll tell you here what we find.' : `We'll tell you what we find within ${days} ${days === 1 ? 'day' : 'days'}.`} Reply MY TIPS any time to see where it stands.`
}
/** What earns what, and what we keep: said to whoever writes TIP alone, and once with somebody's first tip */
export function howWords(r: { newPesewas: number, livePesewas: number, bookedPesewas: number }): string {
  const pays = ([[r.newPesewas, 'if it is new to us'], [r.livePesewas, 'when guests can book it'], [r.bookedPesewas, 'after its first booking']] as const).filter(([p]) => p > 0).map(([p, when]) => `${cedis(p)} ${when}`)
  return [
    'Know a place guests would love? Write TIP and its name, like this: TIP Adukrom kente weavers.',
    ...(pays.length ? [`You get trip credit for what comes of it: ${pays.join(', ')}. There is a most we give in a month, and nothing for a place we know already, one that isn't there, or your own business.`] : []),
    'We keep your number to tell you what we find and to send what you earn.'
  ].join('\n\n')
}
/** Their last tips, newest first, as one message */
export const TIPS_TOLD = 8
export function mineWords(tips: Array<{ name: string, stands: string, earned: number, waits: TipWait | null }>, creditName: string | null, /** Cards of theirs with something left on them, by their pages */ cards: Array<{ link: string, leftPesewas: number }> = []): string {
  if (!tips.length) return 'You haven\'t sent a tip yet. Write TIP and the name of a place to start.'
  const lines = tips.slice(0, TIPS_TOLD).map(t => `• ${t.name}: ${t.stands}${t.earned ? `. ${cedis(t.earned)} earned` : ''}${t.waits ? `; ${TIP_WAITS[t.waits].spotter}` : ''}`)
  return ['Your tips:', ...lines, ...(tips.length > TIPS_TOLD ? [`and ${tips.length - TIPS_TOLD} before those`] : []), ...(cards.length ? ['', 'Your trip credit:', ...cards.map(c => `• ${cedis(c.leftPesewas)}: ${c.link}`)] : []), '', creditName ? `They'll say "Found by ${creditName}". Reply FOUND BY NOBODY to leave your name off.` : 'Would you like "Found by" and your name on the ones we take? Reply FOUND BY and the name to use.'].join('\n')
}
export const creditWords = (name: string | null) => name ? `Done. Places you found will say "Found by ${name}". Reply FOUND BY NOBODY to take it off.` : 'Done. Your name is on none of them.'

export type TipNews = TipVerdict | 'live' | 'booked' | 'partner'
/** What became of a tip, for the template's second value and the text: one sentence or two */
export function newsWords(n: TipNews, pesewas: number | null): string {
  const gets = pesewas ? ` You've earned ${cedis(pesewas)}.` : ''
  return {
    new: `it is new to us, and we're working on it.${gets}`,
    duplicate: 'we knew it already, so it earns nothing this time.',
    wrong: 'we looked and couldn\'t find it, so it earns nothing.',
    own: 'it is your own business, so it earns nothing as a tip. We\'d still like to hear from you about selling with us.',
    live: `guests can book it now.${gets}`,
    booked: `its first booking is done.${gets}`,
    partner: `they passed our call.${gets}`
  }[n]
}
/** What we say first to a business a tip was about (D507): how we heard of it, never from whom */
export const heardWords = (site: string, photo = false) => `We heard of you from somebody who knows ${site}. They gave us your business's name${photo ? ', a photo of it' : ''} and how to find you.`
