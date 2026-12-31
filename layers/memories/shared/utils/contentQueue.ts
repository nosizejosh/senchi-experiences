/**
 * The content queue (#1101, D512, D513), pure, for the server, the page, the
 * tests and the Growth desk's test set: which photo may enter, what the desk's
 * answer has to be, and what is added to it before anyone copies it.
 * docs/code/94-content-queue.md
 */
import { scrubContact } from '../../../concierge/shared/utils/concierge'
import { namesSomeone, priceProblem } from '../../../pipeline/shared/utils/salesDesk'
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

/** One spelling of each mark, so a curly one gets nothing past */
const flat = (s: string) => s.normalize('NFKC').replace(/[’‘ʼ]/g, '\'').replace(/[“”„«»]/g, '"').replace(/[‐‑‒–]/g, '-')
/** Any word with an ending like an address's: a full stop with no space after it is worth a second look too */
const LINK = /https?:|www\.|[A-Za-z0-9-]{2,}\.[a-z]{2,}(?:\/|\b)|\bdot (?:com|org|net|gh|africa)\b|@\w/i
const SAID = /"|(?:^|[\s(])'[^'\n]{3,}[,.!?]'/
const CLAIM = /\b(?:(?:100 ?%|completely|totally|perfectly|entirely) safe|safest|licen[sc]ed|insured|award[- ]?winning|voted|rated|number[- ](?:one|1)|no\. ?1|(?:ghana|africa|the world|the region|the volta)'s (?:best|finest|only|first|top|favou?rite)|(?:the|our) (?:best|finest)(?! (?:part|bit|time|way|seats?|light|hour|moment|reason|thing)\b)|the only (?!(?:sound|thing|noise|light|shade|rush|traffic|hurry|way|plan|question|people|one)s?\b)[\p{L} -]{1,40}? (?:in|on|of) (?:ghana|africa|accra|its kind|the (?:region|country|world|volta|lake|river))|best (?:in|of) (?:ghana|africa|accra|the)|guarantee[ds]?|(?:five|5)[- ]stars?)\b/iu
/** Prices the sales desk's rule isn't looking for: offers in words, and a number in words nothing gave it */
const OFFER = /\b(?:a steal|bargain|buy one|thrown in(?! (?:the|to)\b)|save (?:up to|half|over|money|a (?:little|lot|bit|few|third|quarter))|(?:entry|entrance|booking) fees?|for nothing)\b/i
const TENS = /\b(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?\b/gi
const TEN_WORDS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const ONE_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
/** "Ninety minutes" stands where the page says 90, in words or figures */
function wordNumberKnown(n: string, known: string): boolean {
  const [ten, one] = n.toLowerCase().split(/[- ]/)
  const figure = (TEN_WORDS.indexOf(ten!) + 2) * 10 + (one ? ONE_WORDS.indexOf(one) + 1 : 0)
  return known.toLowerCase().includes(n.toLowerCase()) || new RegExp(`(?<![\\d.,])${figure}(?![\\d]|[.,]\\d)`).test(known)
}
/** How a picture was made is said by code, once and rightly */
const ABOUT_AI = /\b(?:AI|A\.I\.)(?![\p{L}\p{N}])|\b[Aa][Ii][- ](?:made|edited|generated|image|art)\b|\b[Aa]rtificial(?:ly)? (?:intelligence|generated)\b|\b(?:[Cc]omputer|[Mm]achine)[- ]generated\b|\b(?:chatgpt|ChatGPT|Midjourney|midjourney|DALL-?E|Gemini|Photoshop(?:ped)?)\b/u
/** The retreat, said to be on the water (never so, whoever writes it) */
const RETREAT = /\b(?:retreat|flats?|walled garden|senchi(?= (?:on|by|beside)\b))\b/i
const ON_WATER = /\b(?:lake-?side|water-?front|lake-?front|river-?side|(?:lake|river|water) views?|views? (?:of|over) (?:the )?(?:lake|water|river|volta)|(?:on|by|beside|overlooking|next to|along) (?:the )?(?:shores? of |banks? of |edge of )?(?:the )?(?:lake|water|river|volta))\b/gi
/** Said of the retreat, unless the words right before it say no: "not on the lake" */
const wetRetreat = (s: string) => RETREAT.test(s) && [...s.matchAll(ON_WATER)].some(m => !/\b(?:not|isn't|aren't|never|without)(?: [\p{L}']+){0,2} $/iu.test(s.slice(0, m.index)))

/**
 * What can't be published in these words, or null: a part missing or too long,
 * a price or a number nothing gave it, contact details, a link (ours is added
 * by code), words in quotation marks (nobody said them), a claim nobody can
 * check, the retreat on the water, or the first name of someone on the trip.
 * The same for what the desk writes and what a person changes.
 */
export function contentProblem(kind: ContentKind, words: ContentWords, o: { rules: ContentQueueRules, known: string, names?: string[] }): string | null {
  for (const part of CONTENT_PARTS[kind] as readonly ContentPart[]) {
    const text = flat(words[part] ?? '').trim()
    const where = `${CONTENT_PART_WORDS[part]}: `
    if (!text) return `${where}it is empty.`
    const most = mostWords(part, o.rules)
    if (contentWordCount(text) > most || text.length > CONTENT_PART_CHARS) return `${where}it is over ${most} words.`
    if (scrubContact(text).removed.length || /\[(?:number|email|code) removed\]/.test(text)) return `${where}it has a phone number, an email address or a code in it.`
    if (LINK.test(text)) return `${where}it has a link or an address in it. The right link is added when you copy.`
    if (SAID.test(text)) return `${where}it has words in quotation marks. Nobody said them, so leave the marks out.`
    const claim = CLAIM.exec(text)
    if (claim) return `${where}"${claim[0]}" is a claim nobody can check.`
    if (ABOUT_AI.test(text)) return `${where}it says how the picture was made. That is added when you copy, where AI was used.`
    const tens = (text.match(TENS) ?? []).some(n => !wordNumberKnown(n, o.known))
    if (tens || OFFER.test(text) || priceProblem(text, o.known)) return `${where}it reads as a price, something free or off, or a number nothing gave it. The page has the price, so leave it out.`
    const wet = text.split(/(?<=[.!?])\s+/).some(wetRetreat)
    if (wet) return `${where}it puts the retreat on the water. It is a walled garden, 15 minutes' drive from the lake.`
    const name = (o.names ?? []).some(n => namedIn(text, n, flat(o.known)))
    if (name) return `${where}it has the name of someone on the trip.`
  }
  return null
}
/** First names that are ordinary words too: only with a capital, and not where any word would have one */
const ORDINARY = new Set(['hope', 'grace', 'joy', 'mercy', 'patience', 'blessing', 'gift', 'faith', 'comfort', 'charity', 'prince', 'precious', 'rose', 'may', 'will', 'mark', 'sunny', 'happy', 'lucky', 'bright', 'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'april', 'june', 'august', 'summer', 'art', 'bill', 'frank', 'love', 'angel', 'star', 'an', 'so', 'jay', 'ray', 'sky', 'dawn', 'eve', 'pat', 'sue', 'rich', 'guy', 'king', 'victor', 'christian'])
/** How people are called before a name, which are no name themselves */
const CALLED = new Set(['auntie', 'aunty', 'aunt', 'uncle', 'mama', 'papa', 'mum', 'mom', 'dad', 'maame', 'nana', 'mr', 'mrs', 'ms', 'miss', 'dr', 'big', 'little', 'old', 'the', 'and', 'of', 'bro', 'sis', 'sister', 'brother', 'my', 'baby'])
/** A name, however it is typed, whole or a part of it ("Auntie Ama" is Ama too). In `known` too, it is a business's, and let through */
function namedIn(text: string, name: string, known = ''): boolean {
  const whole = flat(name).trim()
  return [whole, ...whole.split(/[\s.]+/).filter(p => p !== whole && p.length > 2 && !CALLED.has(p.toLowerCase()))].some(n => wordIn(text, n) && !wordIn(known, n))
}
function wordIn(text: string, n: string): boolean {
  if (n.length < 2 || CALLED.has(n.toLowerCase())) return false
  const it = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (!ORDINARY.has(n.toLowerCase())) return new RegExp(`(?<![\\p{L}\\p{N}])${it}(?![\\p{L}\\p{N}])`, 'iu').test(text)
  return new RegExp(`(?<=[\\p{L}\\p{N},] )${it}(?![\\p{L}\\p{N}])`, 'u').test(text)
}

/** "The Adomi Bridge" names nobody */
const LANDMARK = /\b[Tt]he \p{Lu}[\p{L}'-]+ (?:Bridge|Dam|Island|Lake|River|Falls|Waterfall|Beach|Hills?|Mountains?|Castle|Park|Gardens?|Market|Retreat|Pier|Gorge|Forest|Reserve)\b/gu

/**
 * What a colleague says is in the picture, checked before a model sees it.
 * The plan forgets its people's names after a while, so a name in two parts,
 * an account and a link are refused by their look; one first name alone then
 * gets through, and the page asks for none.
 */
export function showsProblem(shows: string, names: string[], place = ''): string | null {
  const s = flat(shows).trim()
  if (s.length < 10 || s.length > 300) return 'Say what is in the picture, in 10 to 300 characters.'
  if (scrubContact(s).removed.length || LINK.test(s)) return 'Leave phone numbers, emails, accounts, links and codes out of what is in the picture.'
  if (names.some(n => namedIn(s, n)) || namesSomeone(s.replace(LANDMARK, 'there'), flat(place))) return 'Leave names out of what is in the picture.'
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
