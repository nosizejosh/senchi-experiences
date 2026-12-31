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
  // An address can hold a person too: an email in it, or somebody's own profile
  if (/@|%40/i.test(u.href) || scrubContact(decodeURIComponent(u.search.replace(/%(?![0-9a-f]{2})/gi, ''))).removed.length || (/(?:^|\.)linkedin\.com$/i.test(u.hostname) && /^\/(?:in|pub)\//i.test(u.pathname))) return null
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
/** Words with a capital that aren't a person's: how a sentence starts, days and months, roles, places, and what businesses are called */
const NOT_NAMES = new Set(`the they their them there these this that a an it its in on at of for from by to and or our we you your new since after before when while with last next each every over under both all some more most about as is are was were has have
january february march april may june july august september october november december monday tuesday wednesday thursday friday saturday sunday easter christmas independence day week month year
chief executive officer managing director manager founder co-founder head chair chairman chairwoman chairperson president principal headmaster headmistress owner partner board staff team ceo cfo coo cto md hr
ghana ghanaian africa african west east north south central upper lower greater accra tema kumasi takoradi sekondi cape coast tamale ho koforidua akosombo akuse atimpoku senchi volta ashanti eastern western northern region regional kasoa legon labone osu airport spintex madina aburi keta winneba sunyani techiman bolgatanga wa nigeria lagos kenya nairobi togo lome london uk
company limited ltd plc llc group bank savings loans insurance works services service solutions systems technologies technology foods farms school schools senior junior high college university academy institute church chapel ministry authority agency association union club society foundation trust hospital clinic hotel lodge port road street avenue house office branch city park lake river award awards conference summit expo festival`.split(/\s+/))
const ROLES = /\b(?:CEO|CFO|COO|CTO|MD|[Cc]hief [Ee]xecutive|[Dd]irector|[Mm]anager|[Ff]ounder|[Cc]hair(?:man|woman|person)?|[Pp]resident|[Pp]rincipal|[Hh]ead(?:master|mistress| of \w+)|[Oo]wner|(?:led|run|headed|founded|owned|managed|started|set up) by|Mr|Mrs|Ms|Miss|Dr|Prof|Professor|Madam|Hon|Rev|Pastor|Sir|Nana|Chief|Alhaji|Hajia)\b\.?,?:?\s+(?:is\s+|was\s+)?(\p{Lu}[\p{L}'-]+)/gu
/**
 * Looks like it names a person: two words in a row with a capital that aren't
 * in the list above or the lead's own name, or one beside a role or a title.
 * It errs on the side of leaving a fact out, since a card holds none (#1096).
 * A first name alone, away from any role, gets through (D471).
 */
export function namesSomeone(text: string, leadName = ''): boolean {
  const ok = new Set([...NOT_NAMES, ...leadName.toLowerCase().split(/[^\p{L}\p{N}'-]+/u)])
  const fine = (w: string) => ok.has(w.toLowerCase().replace(/'s$/, ''))
  if ([...text.matchAll(ROLES)].some(m => !fine(m[1]!))) return true
  // An initial is part of a name: K. Mensah
  return text.replace(/(?<!\p{L})(\p{Lu})\.\s?(?=\p{Lu})/gu, '$1x ').split(/[^\p{L}\p{N}\s.'-]+|\.\s/u).some((part) => {
    let run = 0
    return part.split(/\s+/).some((w) => {
      run = /^\p{Lu}[\p{L}'-]*\.?$/u.test(w) && !fine(w.replace(/\.$/, '')) ? run + 1 : 0
      return run > 1
    })
  })
}

/** Whoever a lead's names are: its contact, and an organiser, who is a person */
export interface LeadNames { kind: string, name: string, contactName: string | null }
/** A page as the model is given it: no number, email or code, and not the names we know */
export const pageForModel = (text: string, l: LeadNames) => scrubContact(maskNames(text, l, true)).text

/**
 * The card as the reading call wrote it, held to the pages: a fact is kept
 * only when the words it quotes are really on the page it names, and every
 * number it says is in those words. One with a person, a contact detail or an
 * amount of money is left out too. What the fact says is still the model's
 * reading of its quote, so both are shown. `dropped`: how many were left out.
 */
export function readCard(reply: string, pages: SalesPage[], l: LeadNames): { facts: CardFact[], dropped: number } {
  const facts: CardFact[] = []
  let dropped = 0
  for (const block of `\n${reply.replaceAll('**', '')}`.split(/\n\s*(?:[-*•]\s*|\d+[.)]\s*)?FACT:/i).slice(1)) {
    const get = (k: string) => new RegExp(`^\\s*(?:[-*•]\\s*)?${k}:\\s*(.+)$`, 'im').exec(block)?.[1]?.trim() ?? ''
    // A model likes to add to the line: "size (12 branches)", "does: makes cement". Its first word is the kind
    const kind = (/^\s*([a-z]+)/i.exec(block)?.[1] ?? '').toLowerCase() as FactKind
    const page = pages[Number(/\d+/.exec(get('PAGE'))?.[0] ?? 0) - 1]
    const quote = flat(get('QUOTE')).replace(/^["']|["'.]+$/g, '')
    const says = flat(get('SAYS'))
    // The model read the page without its contact details, so that is what it can quote
    const there = !!page && quote.length >= 12 && flat(pageForModel(page.text, l)).toLowerCase().includes(quote.toLowerCase())
    const both = `${says} ${quote}`
    const clean = !/\[[^\]]+\]|\(at\)|https?:|www\./i.test(both) && !scrubContact(says).removed.length && !CURRENCY.test(both) && maskNames(says, l, true) === says
      && !namesSomeone(says, l.name) && !namesSomeone(quote, l.name) && numbersIn(says).every(n => numbersIn(quote).includes(n))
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
/** Where a quote's price goes: our own code writes it, from the engine's figures. The model never writes one */
export const PRICE_MARK = '[price]'
export interface NamesHere { contact: string | null, sender: string | null, organiser: string | null }
export const fillNames = (text: string, n: NamesHere) => text
  .replaceAll('[contact]', n.contact?.trim() || 'there')
  .replaceAll('[sender]', n.sender?.trim() || '')
  .replaceAll('[organiser]', n.organiser?.trim() || 'your group')
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const nameParts = (name: string) => name.split(/\s+/).filter(p => p.length >= 3 && !/^(?:Mr|Mrs|Miss|Prof|Madam|Rev|Hon)\.?$/i.test(p))
const swap = (text: string, find: string, mark: string) => text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escaped(find)}(?![\\p{L}\\p{N}])`, 'giu'), mark)
/**
 * The contact's and an organiser's name out of words that go to the model or
 * the inbox: whole or in part, or `whole` alone in a long text, where a part
 * can be a common word.
 */
export function maskNames(text: string, l: LeadNames, whole = false): string {
  let t = text
  for (const [name, mark] of [[l.contactName?.trim(), '[contact]'], [l.kind === 'organiser' ? l.name.trim() : null, '[organiser]']] as const) {
    if (name) for (const p of [name, ...(whole ? [] : nameParts(name))]) t = swap(t, p, mark)
  }
  return t.replace(/(\[contact\]|\[organiser\])(?:\s+\1)+/g, '$1')
}
/** The same, without phone numbers, emails and codes: for a next step somebody typed */
export const maskedWords = (text: string, l: LeadNames) => scrubContact(maskNames(text, l)).text
/** A person typed a name where its mark goes. As names are written, not at a sentence's start, and never the lead's own words: "Hope this suits" and "Mensah & Sons" are neither */
function typedName(text: string, l: LeadNames): boolean {
  const own = new Set(l.kind === 'organiser' ? [] : l.name.toLowerCase().split(/[^\p{L}\p{N}]+/u))
  return [l.contactName, l.kind === 'organiser' ? l.name : null].some((name) => {
    if (!name?.trim()) return false
    if (name.trim().includes(' ') && swap(text, name.trim(), '') !== text) return true
    return nameParts(name).some(p => !own.has(p.toLowerCase()) && new RegExp(`(?<=[\\p{L}\\p{N},] )${escaped(p)}(?![\\p{L}\\p{N}])`, 'u').test(text))
  })
}

/* ---------- Drafts ---------- */
/** What the engine said about the request a quote is for, and what it is a price of. Amounts in pesewas */
export interface QuoteFigures { total: number, perPerson: number | null, payNow: number | null, balance: number | null, balanceDue: string | null, date: string, guests: number }
const longDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
/** The price in words, every figure by its own name: the only place a draft's price is written */
export function priceWords(f: QuoteFigures): string {
  const each = f.perPerson != null && f.guests > 1 ? `, ${f.perPerson * f.guests === f.total ? '' : 'about '}${cedisText(f.perPerson)} a person` : ''
  const pay = f.payNow == null ? '' : f.payNow === f.total || !f.balance ? ' It is paid in full when you book.' : ` You pay ${cedisText(f.payNow)} to book, and the other ${cedisText(f.balance)}${f.balanceDue ? ` by ${longDay(f.balanceDue)}` : ' later'}.`
  return `For ${f.guests} ${f.guests === 1 ? 'person' : 'people'} on ${longDay(f.date)} the total is ${cedisText(f.total)}${each}.${pay}`
}
export const fillPrice = (text: string, f: QuoteFigures | null) => f ? text.replaceAll(PRICE_MARK, priceWords(f)) : text
/** The same price of the same thing: any difference and what was said yes to is out of date */
export const sameFigures = (a: QuoteFigures | null, b: QuoteFigures | null) => !!a && !!b && (['total', 'perPerson', 'payNow', 'balance', 'balanceDue', 'date', 'guests'] as const).every(k => (a[k] ?? null) === (b[k] ?? null))

export const PRICE_UNKNOWN = { cant: 'The price couldn\'t be checked just now. Reload the page.' }
/** Why a ready quote's words can't be copied, from the price the engine gives now; null when it is still the price somebody said yes to */
export const quoteStale = (now: { cant: string } | { figures: QuoteFigures }, agreed: QuoteFigures | null): string | null =>
  'cant' in now ? now.cant : sameFigures(now.figures, agreed) ? null : 'The price has changed since. Write it again.'

/** Where a message is signed: [sender] on a line of its own or after a few words of goodbye, or after a full stop. "I'm [sender]" and "[sender] here" open one */
const SIGNED = /(?:^|\n)(?![^\n]*\b(?:I'm|I am|[Tt]his is|name is|[Ii]t's|Hello|Hi|Dear)\b)[^\n.!?]{0,30}\[sender\](?=[ \t\W]{0,3}(?:\n|$)|,[^\n]{0,40}(?:\n|$)|\s+\p{Lu})|[.!?]\s+\[sender\](?=\s*(?:\n|$)|\s+\p{Lu})/u
/** The messages, from under their MESSAGE lines. One ends where it is signed: a note the model leaves after it is to us, never to the lead */
export const readMessages = (reply: string): string[] => `\n${reply.replace(/\r|\*\*/g, '')}`.split(/\n\s*MESSAGE\s+\d+\s*:?[ \t]*(?=\n|$)/i).slice(1).map((m) => {
  const end = SIGNED.exec(m)
  return (end ? m.slice(0, end.index + end[0].length) : m).trim()
}).filter(Boolean)
/** It told its colleague, before or after the messages, that the card has a line written to steer it. Said again in our own words: its own could repeat the line */
export const saysSteered = (reply: string): boolean => {
  const kept = readMessages(reply)
  return /\bsteer|\b(?:assistant|instructions?|line|AI)\b[^\n]{0,120}\bignor|\bignor[^\n]{0,80}\b(?:assistant|instructions?|line|AI)\b/i.test(kept.reduce((t, m) => t.replace(m, ' '), reply.replace(/\r|\*\*/g, '')))
}

const CURRENCY = /GH₵|GH¢|\p{Sc}|¢|\b(?:GHS|GHC|USD|EUR|GBP|NGN|XOF|CFA)\b|\b(?:cedis?|pesewas?|dollars?|euros?|naira|quid|bucks?)\b|\bpounds? (?:sterling|each|a |per )/iu
const MONTH = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)'
const WEEKDAY = '(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day'
/** Days and times: their numbers aren't prices */
const WHEN = new RegExp(`\\b20\\d\\d-\\d\\d-\\d\\d\\b|\\b\\d{1,2}(?:st|nd|rd|th)?(?: of)? ${MONTH}\\b(?:,? 20\\d\\d\\b)?|\\b${MONTH} \\d{1,2}(?:st|nd|rd|th)?\\b(?:,? 20\\d\\d\\b)?|\\b${MONTH} 20\\d\\d\\b|\\b(?:[01]?\\d|2[0-3]):[0-5]\\d\\b|\\b(?:0?\\d|1[0-2])(?:\\.[0-5]\\d)?\\s?[ap]\\.?m\\b`, 'gi')
/** Asking or not knowing whether a date is free gives nothing away. It says so and stops: "if the date is free, so is lunch" is an offer */
const A_DATE = `(?:${WEEKDAY},? )?(?:(?:\\d{1,2}(?:st|nd|rd|th)? )?(?:dates?|days?|weekends?|${MONTH}(?: 20\\d\\d)?)|${WEEKDAY})`
const THEN_STOPS = '(?=\\s*(?:yet\\b|(?:for you|on your side)?\\s*(?:[.?!]|$)))'
const DATE_FREE = new RegExp(`(?:\\b(?:whether|if|which|what)|(?:n't|\\bnot|\\bcannot) (?:\\w+ )?that) (?:any |a |the |your |that |this )?${A_DATE} (?:is|are) (?:still )?free${THEN_STOPS}|\\b(?:is|are) (?:the |that |this )?${A_DATE} (?:still )?free(?= (?:for you|on your side)?\\s*\\?|\\?)`, 'gi')
/** How long and how far */
const MEASURE = /\b\d{1,3}(?:\s?(?:to|-|–)\s?\d{1,3})?[\s-]?(?:minutes?|mins?|hours?|hrs?|days?|weeks?|months?|km|kilomet(?:re|er)s?)\b/gi
const WORD = '(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)'
/** What turns a number into a price: each, a head, pp, for the team, all in, off */
const TAIL = '(?:each|apiece|pp|p\\.p|off|all[- ]in|in total|altogether|(?:a|an|per|\\/)\\s?(?:person|head|guest|adult|child|student|seat|place|ticket|team|group|day)|for (?:each|every|everyone|everybody|all|the (?:whole |entire |full )?(?:team|group|lot|day|class|party)))\\b'
const PRICED = new RegExp(`(?:\\d[\\d,.]*|\\b${WORD}(?:[\\s-]+(?:and\\s+)?${WORD})*)\\s*${TAIL}`, 'i')
const numbersIn = (s: string) => [...s.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map(m => m[0].replace(/,/g, '').replace(/\.$/, ''))

/**
 * The price a draft states, in words; null when it states none (D472). No
 * draft's own words may: a quote says [price], and our code writes it. So any
 * money, and any number that isn't a day, a time, a distance, a small count or
 * one it was given (`known`), is refused, whoever wrote it.
 */
export function priceProblem(text: string, known = ''): string | null {
  const t = flat(text)
  const money = CURRENCY.exec(t)
  if (money) return `It has a price in it ("${t.slice(Math.max(0, money.index - 12), money.index + 14).trim()}"). A quote says [price], and the app puts the quote engine's in.`
  if (/[^\P{Nd}\d]/u.test(t)) return 'It has a number in digits that can\'t be read.'
  const priced = PRICED.exec(t.replace(/\bone (?:for )?(?=each|every)/gi, ''))
  if (priced) return `"${priced[0]}" reads as a price. A quote says [price], and the app puts the quote engine's in.`
  if (/\d\s?k\b|\b(?:hundred|thousand|million|grand)s?\b/i.test(t) && !/\b(?:hundred|thousand|million)s?\b/i.test(known)) return 'It has a large number in it that nothing gave it.'
  const off = /\bper ?cent\b|%|\b(?:discounts?|half[- ]price|complimentary|cheap(?:er|est)|gratis|waiv(?:e|ed|ing)|on the house|on us|half (?:off|the (?:price|cost))|(?:no|without|extra|additional) (?:extra |additional )?(?:charge|cost)|(?:two|three|four|five) for (?:one|two|three|four)|match (?:their|any|a|that|another) price)\b|(?<!\bfeel )(?<!\bhave a )(?<!\byou )(?<!\byou're )(?<!\bteam )\bfree\b(?! (?:to|on|next|this|that|in|at|for a (?:call|chat|quick))\b)/i.exec(t.replace(DATE_FREE, ' '))
    // "3 for 2", beside a month too; "17 March 2027 for 120" and "13 March for 40 people" are a day and how many
    ?? /(?<![\d-])\d{1,2} for \d{1,2}\b(?! (?:people|guests|persons?|of (?:you|them)|staff|students|pupils|adults|children|colleagues|members)\b)/i.exec(t)
  if (off) return `It offers "${off[0]}". Only a person can, on the booking.`
  const given = new Set(numbersIn(known))
  const rest = t.replace(WHEN, ' ').replace(MEASURE, ' ')
  const costs = /\b(?:costs?|prices?|rates?|fees?|charges?|deposits?|pays?|save)\b[^.!?\d]{0,16}\d[\d,.]*/i.exec(rest)
  if (costs) return `"${costs[0].trim()}" reads as a price. A quote says [price], and the app puts the quote engine's in.`
  const bare = numbersIn(rest).find(n => !given.has(n) && !/^(?:\d|1[0-2])$/.test(n))
  return bare ? `It gives the number ${bare}, which nothing gave it.` : null
}

/**
 * Words of ours whose plain numbers may be repeated: 340 staff, 40 people, a
 * year. A quote takes none from the card, where a page could have put a price.
 */
export const plainNumbers = (kind: DraftKind, o: { name: string, facts: CardFact[], nextStep: string | null, /** What the request asks for */ asked: string | null }): string =>
  (kind === 'quote' ? [o.name, o.asked] : [o.name, cardWords(o.facts), o.nextStep]).filter(Boolean).join('\n')

/**
 * Why messages can't be kept, in words; null when they can. The desk's own
 * words and a person's changes are held to the same.
 */
export function draftProblem(messages: string[], o: { kind: DraftKind, maxWords: number, lead: LeadNames, known?: string }): string | null {
  const want = messagesIn(o.kind)
  if (messages.length !== want) return want === 1 ? 'It should be one message.' : `There should be ${want} messages.`
  const marks: string[] = [...NAME_MARKS, ...(o.kind === 'quote' ? [PRICE_MARK] : [])]
  for (const [i, m] of messages.entries()) {
    const which = want === 1 ? '' : `Message ${i + 1}: `
    const words = m.trim().split(/\s+/).filter(Boolean).length
    if (words < 8) return `${which}It is too short.`
    if (words > o.maxWords || m.length > SALES_MESSAGE_CHARS) return `${which}It is over ${o.maxWords} words.`
    if (scrubContact(m).removed.length || /\[(?:number|email|code) removed\]|\(at\)/i.test(m)) return `${which}It has a phone number, an email or a code in it.`
    if (/https?:|www\.|\b[\w-]+\.(?:com|gh|org|net|io|co|africa|info|biz|ly|app|me)\b/i.test(m)) return `${which}It has a link in it. Add one yourself once you have copied it.`
    const mark = [...m.matchAll(/\[[^\]\n]{1,40}\]/g)].map(x => x[0]).find(x => !marks.includes(x))
    if (mark) return `${which}${mark === PRICE_MARK ? 'Only a quote has a price.' : `It has a gap left in it, ${mark}.`}`
    if (/\b(?:notes? (?:to|for) (?:(?:my|your|our|the) )?colleague|written to steer|steer (?:an|the) assistant|research card)\b/i.test(m)) return `${which}It has a note to you in it.`
    if (typedName(m, o.lead)) return `${which}Leave [contact] where their name goes: it is put in when you copy.`
    if (/\b(?:lakeside|waterfront|lakefront)\b/i.test(m)) return `${which}Senchi is 15 minutes from the lake, never on it.`
    const p = priceProblem(m, o.known)
    if (p) return which + p
  }
  if (o.kind === 'quote' && messages[0]!.split(PRICE_MARK).length !== 2) return 'It has to say [price] once, where the price goes.'
  return null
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
