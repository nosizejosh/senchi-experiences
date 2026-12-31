/**
 * The content queue (#1101, D512, D513), pure, for the server, the page, the
 * tests and the Growth desk's test set: which photo may enter, what the desk's
 * answer has to be, and what is added to it before anyone copies it.
 * docs/code/94-content-queue.md
 */
import { scrubContact } from '../../../concierge/shared/utils/concierge'
import { priceProblem } from '../../../pipeline/shared/utils/salesDesk'
import { isQuiet } from '../../../themes/shared/utils/occasions'
import type { ContentQueueRules } from './contentQueueRules'

export type ContentKind = 'post' | 'kit'
/** What a person says a picture is. A guest who ticked that AI was used can't be overruled down to `camera` */
export const PICTURE_MADE = ['camera', 'ai_edited', 'ai_made'] as const
export type PictureMade = typeof PICTURE_MADE[number]
export const PICTURE_MADE_WORDS: Record<PictureMade, string> = { camera: 'A photo, no AI', ai_edited: 'A photo changed with AI', ai_made: 'Made with AI' }
/** Added to everything that goes with it, by code and never by the desk */
export const PICTURE_MADE_LABEL: Record<PictureMade, string | null> = { camera: null, ai_edited: 'Image edited with AI.', ai_made: 'Image made with AI.' }
export const pictureMadeAllowed = (made: PictureMade, guestSaidAi: boolean) => !(guestSaidAi && made === 'camera')

/* ---------- Which photo may enter ---------- */

export interface PhotoFacts {
  kind: string
  shelf: string
  publicOkAt: Date | null
  hiddenFromStory: boolean
  /** Whoever added it has left the plan, so they can't reach the album to take it back */
  adderLeft: boolean
  themeSlug: string
  endsOn: string
  /** The album is open: a photo goes with its album */
  albumOpen: boolean
}
const plusDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
/** Why a photo may not be used, or null. Asked again every time one is shown, approved or downloaded: a no counts at once */
export function whyNotPhoto(p: PhotoFacts, o: { today: string, afterDays: number }): string | null {
  if (p.kind !== 'photo' || p.shelf !== 'group') return 'Only a photo a guest added can be used.'
  if (!p.publicOkAt) return 'Whoever added it hasn\'t said it may be used, or took that back.'
  if (p.hiddenFromStory) return 'Someone on the trip marked it Not in our story.'
  if (p.adderLeft) return 'Whoever added it has left the trip\'s plan.'
  if (isQuiet(p.themeSlug)) return 'It is from a quiet occasion: those photos are never used.'
  if (!p.albumOpen) return 'The album has ended.'
  if (o.today < plusDays(p.endsOn, o.afterDays)) return `The trip isn't over for long enough yet: it can enter from ${plusDays(p.endsOn, o.afterDays)}.`
  return null
}

/* ---------- What the desk answers ---------- */

export const CONTENT_PARTS = { post: ['caption', 'cardTitle', 'card', 'guide'], kit: ['message'] } as const satisfies Record<ContentKind, readonly string[]>
export type ContentPart = typeof CONTENT_PARTS[ContentKind][number]
export const CONTENT_PART_WORDS: Record<ContentPart, string> = { caption: 'Caption', cardTitle: 'WhatsApp card: title', card: 'WhatsApp card: words', guide: 'Guide paragraph', message: 'Message for the partner\'s customers' }
export type ContentWords = Partial<Record<ContentPart, string>>
/** As the instructions name them. NOTE is for a colleague and is never published */
const LABELS: Record<ContentPart, string> = { caption: 'CAPTION', cardTitle: 'CARD TITLE', card: 'CARD', guide: 'GUIDE', message: 'MESSAGE' }
export const CARD_TITLE_WORDS = 8
export const CONTENT_PART_CHARS = 2000

/** The parts by their labels, each once, and the note; null when a part is missing. Anything before the first label is a note too */
export function readContent(kind: ContentKind, reply: string): { words: ContentWords, note: string | null } | null {
  const parts = CONTENT_PARTS[kind] as readonly ContentPart[]
  const label = new RegExp(`^[ \\t]*(${[...parts.map(p => LABELS[p]), 'NOTE'].join('|')})[ \\t]*:[ \\t]*`, 'gm')
  const text = reply.replace(/\r|\*\*/g, '')
  const found = [...text.matchAll(label)]
  const words: ContentWords = {}
  const notes = [text.slice(0, found[0]?.index ?? 0).trim()]
  for (const [i, m] of found.entries()) {
    const said = text.slice(m.index + m[0].length, found[i + 1]?.index).trim()
    const part = parts.find(p => LABELS[p] === m[1])
    if (!part) notes.push(said)
    else if (words[part] != null) return null
    else words[part] = said
  }
  if (parts.some(p => !words[p])) return null
  const note = notes.filter(n => n && !/^none\.?$/i.test(n)).join(' ').replace(/\s+/g, ' ').slice(0, 500)
  return { words, note: note || null }
}

export const contentWordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length
export const mostWords = (part: ContentPart, r: ContentQueueRules): number => ({ caption: r.captionWords, cardTitle: CARD_TITLE_WORDS, card: r.cardWords, guide: r.guideWords, message: r.kitWords })[part]

const LINK = /https?:|www\.|\b[a-z0-9-]+\.(?:com|net|org|gh|co|io|app|example)\b|@\w/i
const SAID = /["“”„«»]/
const CLAIM = /\b(?:(?:100 ?%|completely|totally|perfectly|entirely) safe|licen[sc]ed|insured|award[- ]?winning|voted|number one|no\. ?1|(?:ghana|africa|the world|the region)'s (?:best|finest|only|first|top)|(?:the|our) (?:best|finest)(?! (?:part|bit|time|way|seats?|light|hour|moment|reason|thing)\b)|the (?:only|first) [\p{L} -]{1,40}? (?:in (?:ghana|africa|accra|the (?:region|country|world))|of its kind)|best (?:in|of) (?:ghana|africa|accra|the)|guarantee[ds]?|five[- ]star|top[- ]rated)\b/iu
/** The retreat, said to be on the water (never so, whoever writes it) */
const RETREAT = /\b(?:retreat|flats?|walled garden)\b/i
const ON_WATER = /\b(?:lakeside|waterfront|lakefront|riverside|on the (?:lake|water|river|volta))\b/i

/**
 * What can't be published in these words, or null: a part missing or too long,
 * a price or a number nothing gave it, contact details, a link (ours is added
 * by code), words in quotation marks (nobody said them), a claim nobody can
 * check, the retreat on the water, or the first name of someone on the trip.
 * The same for what the desk writes and what a person changes.
 */
export function contentProblem(kind: ContentKind, words: ContentWords, o: { rules: ContentQueueRules, known: string, names?: string[] }): string | null {
  for (const part of CONTENT_PARTS[kind] as readonly ContentPart[]) {
    const text = words[part]?.trim() ?? ''
    const where = `${CONTENT_PART_WORDS[part]}: `
    if (!text) return `${where}it is empty.`
    const most = mostWords(part, o.rules)
    if (contentWordCount(text) > most || text.length > CONTENT_PART_CHARS) return `${where}it is over ${most} words.`
    if (scrubContact(text).removed.length || /\[(?:number|email|code) removed\]/.test(text)) return `${where}it has a phone number, an email address or a code in it.`
    if (LINK.test(text)) return `${where}it has a link or an address in it. The right link is added when you copy.`
    if (SAID.test(text)) return `${where}it has words in quotation marks. Nobody said them, so leave the marks out.`
    const claim = CLAIM.exec(text)
    if (claim) return `${where}"${claim[0]}" is a claim nobody can check.`
    if (priceProblem(text, o.known)) return `${where}it reads as a price, something free or off, or a number nothing gave it. The page has the price, so leave it out.`
    const wet = text.split(/(?<=[.!?])\s+/).find(s => RETREAT.test(s) && ON_WATER.test(s) && !/\b(?:not|isn't|never)\b/i.test(s))
    if (wet) return `${where}it puts the retreat on the water. It is a walled garden, 15 minutes' drive from the lake.`
    const name = (o.names ?? []).find(n => n.length > 2 && namedIn(text, n) && !namedIn(o.known, n))
    if (name) return `${where}it has the name of someone on the trip.`
  }
  return null
}
const namedIn = (text: string, name: string) => new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(text)

/** What a colleague says is in the picture, checked before a model sees it */
export function showsProblem(shows: string, names: string[]): string | null {
  const s = shows.trim()
  if (s.length < 10 || s.length > 300) return 'Say what is in the picture, in 10 to 300 characters.'
  if (scrubContact(s).removed.length) return 'Leave phone numbers, emails and codes out of what is in the picture.'
  if (names.some(n => n.length > 2 && namedIn(s, n))) return 'Leave names out of what is in the picture.'
  return null
}

/* ---------- What is copied and downloaded ---------- */

/** A page of ours, tagged so a booking it brings is counted (attribution.ts) */
export const postLink = (site: string, o: { product: { slug: string, kind: string } | null, theme: string }, source: 'social' | 'whatsapp') =>
  `${site.replace(/\/+$/, '')}${o.product ? `/${o.product.kind === 'stay_night' ? 'stays' : 'experiences'}/${o.product.slug}` : `/${o.theme}`}?utm_source=${source}&utm_medium=guest-photo`
export const kitLink = (site: string, partnerSlug: string) => `${site.replace(/\/+$/, '')}/partners/${partnerSlug}?ref=${partnerSlug}`

export interface ContentCopy { key: 'caption' | 'card' | 'guide' | 'message', label: string, text: string }
/** Everything there is to copy, whole: the words, then that AI was used where it was, then our link */
export function contentCopies(kind: ContentKind, words: ContentWords, made: PictureMade, links: { social: string, whatsapp: string }): ContentCopy[] {
  const whole = (...parts: Array<string | null | undefined>) => parts.filter(Boolean).join('\n\n')
  const label = PICTURE_MADE_LABEL[made]
  return kind === 'kit'
    ? [{ key: 'message', label: 'Message for their customers', text: whole(words.message, label, links.whatsapp) }]
    : [
        { key: 'caption', label: 'Caption', text: whole(words.caption, label, links.social) },
        { key: 'card', label: 'WhatsApp card', text: whole(`*${words.cardTitle}*\n${words.card}`, label, links.whatsapp) },
        { key: 'guide', label: 'Guide paragraph', text: whole(words.guide, label) }
      ]
}
/** `dodi-island-cruise-ai-edited-1a2b3c.jpg`: what it is of, whether AI was used, and which one. Never who took it or which trip */
export const contentFileName = (o: { about: string, made: PictureMade, id: string }) =>
  `${o.about.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'photo'}${o.made === 'camera' ? '' : `-${o.made.replace('_', '-')}`}-${o.id.replace(/-/g, '').slice(-6)}.jpg`
