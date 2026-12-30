/**
 * The sales desk's rules (#1096, D471 to D473), pure: what a pasted page may
 * be, how the model's words are read back, and what a draft may never say.
 * The model is asked elsewhere; nothing it answers is kept until it has passed
 * here, and a person's change is held to the same. docs/code/81-sales-desk.md
 */
import { cedisText, scrubContact } from '../../../concierge/shared/utils/concierge'
import { daysWithoutNext, isOpenLead, type LeadStage, type NextStepOf } from './pipeline'

/** Pages one card is read from, and how much of each. More is cost with nothing gained (technical: docs/code/55-business-rules.md) */
export const SALES_PAGES = { most: 5, minChars: 80, maxChars: 12_000, urlChars: 500 } as const
export const SALES_MESSAGE_CHARS = 2000
/** The first contact is three messages: the opening, one follow-up, and a last one */
export const APPROACH_MESSAGES = 3

export const DRAFT_KINDS = ['approach', 'follow_up', 'quote'] as const
export type DraftKind = typeof DRAFT_KINDS[number]
export const DRAFT_KIND_WORDS: Record<DraftKind, string> = { approach: 'First contact, three messages', follow_up: 'Follow-up', quote: 'Quote' }
export const messagesIn = (kind: DraftKind) => kind === 'approach' ? APPROACH_MESSAGES : 1

/* ---------- The pages a person pastes ---------- */
export interface SalesPage { url: string, text: string }

/** A public web address, tidied; null for anything else. It is only ever shown as a link: the server never opens it */
export function publicUrl(raw: string): string | null {
  let u: URL
  try { u = new URL(raw.trim()) }
  catch { return null }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || !u.hostname.includes('.') || /^[\d.]+$|\.(?:local|internal|localhost)$/i.test(u.hostname)) return null
  u.hash = ''
  return u.href.length <= SALES_PAGES.urlChars ? u.href : null
}

/** What is wrong with the pages, in words; null when they can be read */
export function pagesProblem(pages: SalesPage[]): string | null {
  if (!pages.length) return 'Paste at least one page.'
  if (pages.length > SALES_PAGES.most) return `At most ${SALES_PAGES.most} pages at a time.`
  for (const [i, p] of pages.entries()) {
    if (!publicUrl(p.url)) return `Page ${i + 1} needs its public web address, like https://example.com/about.`
    const n = p.text.trim().length
    if (n < SALES_PAGES.minChars) return `Page ${i + 1} is too short to say anything. Paste the words of the page.`
    if (n > SALES_PAGES.maxChars) return `Page ${i + 1} is over ${SALES_PAGES.maxChars.toLocaleString('en-GB')} characters. Paste the part that matters.`
  }
  if (new Set(pages.map(p => publicUrl(p.url))).size !== pages.length) return 'The same page is there twice.'
  return null
}

/* ---------- The research card ---------- */
export const FACT_KINDS = ['does', 'size', 'reason'] as const
export type FactKind = typeof FACT_KINDS[number]
export const FACT_WORDS: Record<FactKind, string> = { does: 'What they do', size: 'Size', reason: 'Why write now' }
export interface CardFact { kind: FactKind, says: string, /** The page's own words it rests on */ quote: string, url: string }

const flat = (s: string) => s.normalize('NFKC').replace(/[’‘]/g, '\'').replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim()
const NAME = '[A-Z][a-zà-ÿ\'-]+(?:\\s+[A-Z][a-zà-ÿ\'.-]*)+'
const ROLE = '(?:CEO|CFO|COO|CTO|MD|[Cc]hief [Ee]xecutive(?: [Oo]fficer)?|[Mm]anaging [Dd]irector|[Dd]irector|[Mm]anager|[Ff]ounder|[Cc]o-[Ff]ounder|[Hh]ead(?: of [\\w ]{2,30}?)?|[Cc]hair(?:man|woman|person)?|[Pp]resident|[Pp]rincipal|[Hh]eadmaster|[Hh]eadmistress|[Oo]wner|[Pp]artner)'
const NAMES = [
  /\b(?:Mr|Mrs|Ms|Miss|Dr|Prof|Professor|Madam|Hon|Rev|Pastor|Sir|Nana|Chief|Alhaji|Hajia)\b\.?\s+[A-Z][a-z]/,
  new RegExp(`\\b${ROLE}\\b(?:,| is| was|:)?\\s+${NAME}`),
  new RegExp(`${NAME},?\\s+(?:is |was |became )?(?:the |its |their |our |as )?(?:new |current |former )?${ROLE}\\b`),
  new RegExp(`\\b(?:led|run|headed|founded|owned|managed|started|set up) by ${NAME}`)
]
/** Looks like it names a person. It errs on the side of leaving a fact out: a card holds none (#1096) */
export const namesSomeone = (s: string) => NAMES.some(n => n.test(s))

/**
 * The card as the reading call wrote it, held to the pages: a fact is kept
 * only when the words it quotes are really on the page it names. So a fact the
 * model made up, or one with a person or a number in it, never reaches a
 * draft. `dropped` says how many were left out.
 */
export function readCard(reply: string, pages: SalesPage[]): { facts: CardFact[], dropped: number } {
  const facts: CardFact[] = []
  let dropped = 0
  for (const block of `\n${reply}`.split(/\n\s*FACT:/i).slice(1)) {
    const get = (k: string) => new RegExp(`^\\s*${k}:\\s*(.+)$`, 'im').exec(block)?.[1]?.trim() ?? ''
    const kind = block.trim().split(/\s/)[0]!.toLowerCase() as FactKind
    const page = pages[Number(/\d+/.exec(get('PAGE'))?.[0] ?? 0) - 1]
    const quote = flat(get('QUOTE')).replace(/^"|"$/g, '')
    const says = flat(get('SAYS'))
    // The model read the page without its contact details, so that is what it can quote
    const there = !!page && quote.length >= 12 && flat(scrubContact(page.text).text).toLowerCase().includes(quote.toLowerCase())
    const clean = !/\[(?:number|email|code) removed\]/.test(says + quote) && !scrubContact(says).removed.length && !namesSomeone(says) && !namesSomeone(quote)
    if (!FACT_KINDS.includes(kind) || !there || !clean || says.length < 5 || says.length > 300 || quote.length > 300 || facts.length >= 9) { dropped++; continue }
    facts.push({ kind, says, quote, url: publicUrl(page.url)! })
  }
  return { facts: facts.toSorted((a, b) => FACT_KINDS.indexOf(a.kind) - FACT_KINDS.indexOf(b.kind)), dropped }
}
/** The card as the drafting call reads it, as someone else's words */
export const cardWords = (facts: CardFact[]) => facts.map(f => `${FACT_WORDS[f.kind]}: ${f.says}`).join('\n')

/* ---------- Names stay here ---------- */
/** Where a name goes. The model never gets one (D239), and nor does the inbox: they are put in as a person reads or copies */
export const NAME_MARKS = ['[contact]', '[sender]', '[organiser]'] as const
export interface NamesHere { contact: string | null, sender: string | null, organiser: string | null }
export const fillNames = (text: string, n: NamesHere) => text
  .replaceAll('[contact]', n.contact?.trim() || 'there')
  .replaceAll('[sender]', n.sender?.trim() || '')
  .replaceAll('[organiser]', n.organiser?.trim() || 'your group')
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** A contact's name, whole or in part, out of words of ours that go to the model or the inbox */
export function maskContact(text: string, contactName: string | null): string {
  const whole = contactName?.trim()
  if (!whole) return text
  const parts = [whole, ...whole.split(/\s+/).filter(p => p.length >= 3 && !/^(?:Mr|Mrs|Miss|Prof|Madam|Rev|Hon)\.?$/i.test(p))]
  return parts.reduce((t, p) => t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escaped(p)}(?![\\p{L}\\p{N}])`, 'giu'), '[contact]'), text).replace(/\[contact\](?:\s+\[contact\])+/g, '[contact]')
}

/* ---------- Drafts ---------- */
/** What the engine said about the request a quote is for: every figure a draft may use, each by its name */
export interface QuoteFigures { total: number, perPerson: number | null, payNow: number | null, balance: number | null, stops: number[] }

/** The messages, from under their MESSAGE lines */
export const readMessages = (reply: string): string[] => `\n${reply.replace(/\r/g, '')}`.split(/\n\s*\**MESSAGE\s+\d+\**\s*:?[ \t]*(?=\n|$)/i).slice(1).map(m => m.trim()).filter(Boolean)

const MONEY = /(?:GH₵|GH¢|GHC|GHS|₵|¢)\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:k|thousand|million|m)\b)?|\b\d[\d,]*(?:\.\d+)?\s*(?:cedis|cedi|ghs|ghana cedis)\b/gi
/** An amount as pesewas; NaN for one in thousands or odd decimals: the engine never writes those */
export function pesewasOf(m: string): number {
  if (/\d\s?(?:k|thousand|million|m)\b/i.test(m)) return Number.NaN
  const n = /\d[\d,]*(?:\.\d+)?/.exec(m)![0].replace(/,/g, '')
  return /^\d+(?:\.\d{1,2})?$/.test(n) ? Math.round(Number(n) * 100) : Number.NaN
}

/** The price a draft gives that the engine didn't, in words; null when every figure is the engine's (D472). `known`: words of ours it was given, whose plain numbers aren't prices */
export function priceProblem(text: string, figures: QuoteFigures | null, known = ''): string | null {
  const ours = new Set(figures ? [figures.total, figures.perPerson, figures.payNow, figures.balance, ...figures.stops].filter(n => n != null) : [])
  const t = flat(text)
  for (const m of t.matchAll(MONEY)) {
    const amount = pesewasOf(m[0])
    if (!ours.has(amount)) return figures ? `It gives ${m[0].trim()}, which isn't the quote engine's.` : `It gives a price, ${m[0].trim()}. Only a quote has one.`
    // The right figure under the wrong name is a wrong price
    const [before, after] = [t.slice(Math.max(0, m.index - 40), m.index), t.slice(m.index + m[0].length, m.index + m[0].length + 24)]
    if (/^,?\s*(?:each\b|(?:a|per)\s?(?:person|head|guest)\b)/i.test(after) && amount !== figures!.perPerson) return `It gives ${m[0].trim()} as the price for each person.`
    if ((/\btotal(?: (?:price|cost|for|the|your|whole|day|group|of|is|comes|to|all|\d+|people))*:?\s*$/i.test(before) || /^\s*(?:in total|altogether|in all)\b/i.test(after)) && amount !== figures!.total) return `It gives ${m[0].trim()} as the total, which is ${cedisText(figures!.total)}.`
  }
  const rest = t.replace(MONEY, ' ')
  if (/GH₵|GH¢|\bGHS\b|₵|¢|\bcedis?\b|[$€£]|\b(?:US\s?)?dollars?\b|\beuros?\b|\bpounds?\b/i.test(rest)) return 'It writes a price in words or in another currency.'
  const off = /\b\d{1,3}\s?(?:%|per ?cent)|\b(?:discounts?|half price|for free|free of charge|complimentary)\b/i.exec(rest)
  if (off) return `It offers "${off[0]}". Only a person can.`
  const each = /(?<![\d,.])\d[\d,]*\s*(?:a|per)\s?(?:person|head|guest)\b/i.exec(rest)
  if (each) return `It gives a price, ${each[0]}.`
  const given = new Set([...known.matchAll(/\d[\d,]*/g)].map(m => m[0].replace(/,/g, '')))
  const bare = [...rest.matchAll(/(?<![\d.,:/-])(?:\d{1,3}(?:,\d{3})+|\d{3,})(?![\d:/-]|[.,]\d)/g)].map(m => m[0]).find(n => !given.has(n.replace(/,/g, '')) && !/^20\d\d$/.test(n))
  if (bare) return `It gives the number ${bare}, which nothing gave it.`
  if (figures && !t.includes(cedisText(figures.total)!)) return `It doesn't give the total, ${cedisText(figures.total)}.`
  return null
}

/**
 * Words of ours whose plain numbers may be repeated: 300 staff, 40 people, a
 * year. A quote takes none from the card: a page could have written a price
 * there with no currency to give it away.
 */
export const plainNumbers = (kind: DraftKind, o: { name: string, facts: CardFact[], nextStep: string | null, /** What the request asks for */ asked: string | null }): string =>
  (kind === 'quote' ? [o.name, o.asked] : [o.name, cardWords(o.facts), o.nextStep]).filter(Boolean).join('\n')

/**
 * Why messages can't be kept, in words; null when they can. The desk's own
 * words and a person's changes are held to the same.
 */
export function draftProblem(messages: string[], o: { kind: DraftKind, figures: QuoteFigures | null, maxWords: number, known?: string, contactName?: string | null }): string | null {
  const want = messagesIn(o.kind)
  if (messages.length !== want) return want === 1 ? 'It should be one message.' : `There should be ${want} messages.`
  for (const [i, m] of messages.entries()) {
    const which = want === 1 ? '' : `Message ${i + 1}: `
    const words = m.trim().split(/\s+/).filter(Boolean).length
    if (words < 8) return `${which}It is too short.`
    if (words > o.maxWords || m.length > SALES_MESSAGE_CHARS) return `${which}It is over ${o.maxWords} words.`
    if (scrubContact(m).removed.length || /\[(?:number|email|code) removed\]/.test(m)) return `${which}It has a phone number, an email or a code in it.`
    const mark = [...m.matchAll(/\[[^\]\n]{1,40}\]/g)].map(x => x[0]).find(x => !(NAME_MARKS as readonly string[]).includes(x))
    if (mark) return `${which}It has a gap left in it, ${mark}.`
    if (o.contactName && maskContact(m, o.contactName) !== m) return `${which}Leave [contact] where their name goes: it is put in when you copy.`
    if (/\b(?:lakeside|waterfront|lakefront)\b/i.test(m)) return `${which}Senchi is 15 minutes from the lake, never on it.`
    if (o.kind !== 'quote') {
      const p = priceProblem(m, null, o.known)
      if (p) return which + p
    }
  }
  return o.kind === 'quote' ? (o.figures ? priceProblem(messages[0]!, o.figures, o.known) : 'There is no price for it.') : null
}

/* ---------- What is due ---------- */
/** A lead that is past its first contact, with a step due today or before, or none for longer than R13 lets it (`days`) */
export function followUpDue(l: NextStepOf & { stage: LeadStage }, today: string, days: number | null): boolean {
  if (!isOpenLead(l.stage) || l.stage === 'found') return false
  if (l.nextStep && l.nextOn) return l.nextOn <= today
  return days != null && (daysWithoutNext(l, today) ?? 0) > days
}
/** The Monday of a day's week: a batch is proposed once in it */
export function weekOf(day: string): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7)
  return d.toISOString().slice(0, 10)
}
