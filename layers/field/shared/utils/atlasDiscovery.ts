/**
 * Leads for the atlas (#1111, D499, D500), pure: what the Supply desk may keep
 * of a page a person pasted, which things guests asked for are counted and how,
 * and what a lead says. Nothing a model answers is kept until it has passed
 * here. docs/code/77-atlas.md
 */
import { scrubContact } from '../../../concierge/shared/utils/concierge'
import { START_PLACES } from '../../../catalogue/shared/utils/nearYou'
import { namesSomeone, priceProblem, publicUrl, SALES_PAGES } from '../../../pipeline/shared/utils/salesDesk'
import { ATLAS_TEXT, nameKey, namesAlike } from './atlas'

/* ---------- The pages a person pastes (D471) ---------- */
export const LEAD_PAGE_KINDS = { register: 'A public register', listing: 'A list or a map', festival: 'A festival calendar', post: 'A public post' } as const
export type LeadPageKind = keyof typeof LEAD_PAGE_KINDS
export const LEAD_PAGE = { minChars: SALES_PAGES.minChars, maxChars: SALES_PAGES.maxChars, title: 100, url: 300, tries: 3 } as const

/** What is wrong with a page, in words; null when it can wait for the desk */
export function leadPageProblem(p: { url: string, title: string, words: string }): string | null {
  if ((publicUrl(p.url)?.length ?? LEAD_PAGE.url + 1) > LEAD_PAGE.url) return 'Give the page\'s public web address, like https://example.com/festivals.'
  if (!p.title.trim() || p.title.trim().length > LEAD_PAGE.title) return `Say what the page is, in up to ${LEAD_PAGE.title} characters.`
  const n = p.words.trim().length
  if (n < LEAD_PAGE.minChars) return 'That is too short to say anything. Paste the words of the page.'
  if (n > LEAD_PAGE.maxChars) return `That is over ${LEAD_PAGE.maxChars.toLocaleString('en-GB')} characters. Paste it in parts, each as a page of its own.`
  return null
}

/* ---------- What the desk made of one ---------- */
export interface FoundLead { name: string, category: string, quote: string | null, where: string | null, when: string | null, why: string | null }

/** What the desk is asked about a page. The kinds are data (D454), so they are in the question */
export const leadsQuestion = (kinds: Array<{ key: string, name: string }>, most: number) =>
  `Pick out at most ${most} things a visitor could do from this page. The kinds are: ${kinds.map(k => `${k.key} (${k.name})`).join(', ')}.`

const flat = (s: string) => s.normalize('NFKC').replace(/[’‘]/g, '\'').replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim()
const NONE = /^(?:none|not said|n\/?a|unknown|-)?\.?$/i
const UNCLEAN = /\[[^\]]+\]|https?:|www\.|@|\b[\w-]+\.(?:com|gh|org|net|io|co|africa|info|biz|ly|app|me)\b/i
/** A price, however it is put: a digit may touch the currency */
const MONEY = /GH₵|GH¢|\p{Sc}|\bGH[SC]? ?\d|(?<!\p{L})(?:GHS|GHC|USD|cedis?|pesewas?|dollars?|bucks|prices?|priced|fees?|costs?|costing|charges?|charged|discount|half[- ]price|(?:per|a) (?:head|person)|\d+ ?(?:each|pp))(?!\p{L})/iu
/** Figures that say how big, how many or since when. Any other over 12 may be a price with nothing beside it ("Adults 40, children 20") */
const FIGURE = /\b(?:1[5-9]|20)\d\d\b|\b\d[\d,]*(?:\.\d+)?[ -]?(?:m|metres?|meters?|feet|ft|acres?|hectares?|steps?|species|birds?|kinds?|rooms?|seats?|years?|people|guests|visitors|villages?|stalls?|looms?|century)\b/gi
/** What only we can say once we have been there */
const PRAISE = /\b(?:safe(?:st|ly)?|official(?:ly)?|licen[sc]ed|certified|guaranteed|the best)\b/i
/** A Ghanaian day name and one more, alone: a person, not a place */
const PERSON = /^(?:Kwadwo|Kojo|Kwabena|Kobina|Kwaku|Kweku|Yaw|Yao|Kofi|Kwame|Kwamena|Kwasi|Kwesi|Adwoa|Adjoa|Abena|Akua|Yaa|Efua|Afua|Ama|Akosua|Esi)\s+\p{L}[\p{L}'-]+$/iu
const TOWNS = START_PLACES.map(p => p.name).join(' ')
/** Words we may keep about a place called `name`: no price, link or number, and nobody but the place itself named */
const cleanFor = (s: string, name: string) => !UNCLEAN.test(s) && !MONEY.test(s) && !priceProblem(s.replace(FIGURE, ' ')) && !namesSomeone(s, `${name} ${TOWNS}`)
/** What a desk outside the app says of a page is held to the same rules, though we can't look at the page (D497) */
export function deskLeadProblem(l: { name: string, quote: string | null, why: string }): string | null {
  if (PERSON.test(l.name.trim()) || UNCLEAN.test(l.name) || MONEY.test(l.name)) return 'Give what the place is called, and no person, price or link.'
  if (!cleanFor(l.why, l.name) || PRAISE.test(l.why)) return 'Say why with no person, price, link or praise.'
  if (l.quote && !cleanFor(l.quote, l.name)) return 'Quote words with no person, price or link in them.'
  return null
}
/** Words that only say what sort of place it is: no lead by themselves */
const SORT = /^(?:the\s+)?(?:beach|festival|market|museum|waterfall|river|lake|hotel|restaurant|tour|boat|park|town|village|home|about us|contact|events?|activities)s?$/i

/**
 * The leads in the desk's answer, held to the page: a name and a quote are kept
 * only when the page has them, word for word, and a place or a season only when
 * it is there too. One that names somebody, or has a price in it, is left out
 * and its lead kept: a business can be called by its owner's name. A place of
 * two words we don't know reads as somebody's name, the safer mistake. What the
 * desk says of why is its own reading, so it is one plain sentence with no
 * figure, or it isn't kept. `dropped`: how many weren't on the page.
 */
export function readLeads(reply: string, page: string, kinds: string[], most: number): { leads: FoundLead[], dropped: number } {
  const there = flat(scrubContact(page).text).toLowerCase()
  const on = (s: string) => there.includes(s.toLowerCase())
  const leads: FoundLead[] = []
  let dropped = 0
  for (const block of `\n${reply.replaceAll('**', '')}`.split(/\n\s*(?:[-*•]\s*|\d+[.)]\s*)?LEAD:/i).slice(1)) {
    const get = (k: string) => flat(new RegExp(`^\\s*(?:[-*•]\\s*)?${k}:\\s*(.+)$`, 'im').exec(block)?.[1] ?? '').replace(/^["']|["']$/g, '')
    const name = flat(block.split('\n')[0]!).replace(/^["']|["'.]+$/g, '')
    const category = (/^[a-z][a-z0-9-]*/i.exec(get('KIND'))?.[0] ?? '').toLowerCase()
    if (name.length < 3 || name.length > ATLAS_TEXT.name || UNCLEAN.test(name) || MONEY.test(name) || PERSON.test(name) || SORT.test(name) || !on(name) || !kinds.includes(category) || leads.length >= most || leads.some(l => nameKey(l.name) === nameKey(name))) { dropped++; continue }
    const quote = get('QUOTE').replace(/[.\s]+$/, '')
    const [where, when, why] = [get('WHERE'), get('WHEN'), get('WHY')]
    const said = (s: string, max: number) => !NONE.test(s) && s.length <= max && on(s) && cleanFor(s, name) ? s : null
    leads.push({
      name, category,
      quote: quote.length >= 12 ? said(quote, 300) : null,
      where: said(where, 100),
      when: said(when, 100),
      why: !NONE.test(why) && why.length <= 200 && !/\d/.test(why) && !PRAISE.test(why) && cleanFor(why, name) ? why : null
    })
  }
  return { leads, dropped }
}

/* ---------- What guests asked for and didn't find (D500) ---------- */
/** Where an ask was heard */
export const ASK_VIAS = { planner: 'In the planner', whatsapp: 'On WhatsApp' } as const
export type AskVia = keyof typeof ASK_VIAS
/** Looked for, and on no list of ours: how many people, never what */
export const OTHER = 'other'

/**
 * What guests may want that we may lack: the only things ever counted, each
 * with its kind and how guests say it. A search or a wish is read for these
 * and nothing else of it is kept (D500). A new one is a line here.
 */
export const WISH_TOPICS: Array<{ topic: string, kind: string | null, says: RegExp }> = [
  { topic: 'kayaking', kind: 'water', says: /\b(?:kayak(?:s|ing)?|canoe(?:s|ing)?)\b/i }, { topic: 'fishing', kind: 'water', says: /\b(?:fishing|go fish|fisherm[ae]n)\b/i }, { topic: 'swimming', kind: 'water', says: /\b(?:swim|swims|swimming)\b/i }, { topic: 'jet ski', kind: 'water', says: /\bjet.?skis?(?:ing)?\b/i },
  { topic: 'paddle boarding', kind: 'water', says: /\bpaddle.?board(?:s|ing)?\b/i }, { topic: 'sailing', kind: 'water', says: /\bsail(?:ing|boats?)?\b/i }, { topic: 'water skiing', kind: 'water', says: /\b(?:water.?ski(?:s|ing)?|wake.?boarding)\b/i }, { topic: 'snorkelling', kind: 'water', says: /\b(?:snorkel(?:l?ing)?|scuba)\b/i },
  { topic: 'pottery', kind: 'craft', says: /\b(?:pottery|potters?(?= (?:workshop|studio|class))|ceramics)\b/i }, { topic: 'weaving', kind: 'craft', says: /\b(?:weav(?:e|er|ers|ing)|kente (?:village|workshop|class|tour|loom)(?:es|s)?)\b/i }, { topic: 'beads', kind: 'craft', says: /\bbeads?\b/i }, { topic: 'batik', kind: 'craft', says: /\b(?:batik|tie.{0,5}dye(?:ing)?)\b/i }, { topic: 'wood carving', kind: 'craft', says: /\b(?:wood.?carv(?:ing|ers?)|carving (?:workshop|class|village|lesson))\b/i },
  { topic: 'painting class', kind: 'craft', says: /\b(?:painting|sip (?:and|&|n) paint|paint (?:and|&|n) sip|art class(?:es)?)\b/i }, { topic: 'cooking class', kind: 'food', says: /\b(?:cook(?:ing|ery) (?:class|lesson|workshop)(?:es|s)?|learn (?:how )?to cook)\b/i }, { topic: 'palm wine', kind: 'food', says: /\bpalm.?wine\b/i }, { topic: 'picnic', kind: 'food', says: /\bpicnics?\b/i }, { topic: 'food tour', kind: 'food', says: /\b(?:food (?:tour|crawl)|street food)s?\b/i },
  { topic: 'cocoa farm', kind: 'farm', says: /\b(?:cocoa (?:farm|tour|plantation)s?|chocolate (?:making|factory|tour))\b/i }, { topic: 'farm visit', kind: 'farm', says: /\b(?:farm (?:visit|tour)s?|visit (?:a|the) farm|fruit picking)\b/i },
  { topic: 'drumming', kind: 'culture', says: /\bdrum(?:s|ming|mers?)?\b/i }, { topic: 'dance class', kind: 'culture', says: /\b(?:danc(?:e|ing) (?:class|lesson)(?:es|s)?|learn (?:how )?to dance|azonto)\b/i }, { topic: 'festival', kind: 'culture', says: /\b(?:festivals?|durbars?)\b/i }, { topic: 'village visit', kind: 'culture', says: /\bvillage (?:visit|tour|walk)s?\b/i }, { topic: 'museum', kind: 'culture', says: /\bmuseums?\b/i },
  { topic: 'hiking', kind: 'nature', says: /\b(?:hik(?:e|es|ing)|trekking)\b/i }, { topic: 'waterfall', kind: 'nature', says: /\bwater ?falls?\b/i }, { topic: 'birdwatching', kind: 'nature', says: /\bbird.?watch(?:ing)?\b/i }, { topic: 'horse riding', kind: 'nature', says: /\b(?:horse.?(?:back )?rid(?:e|es|ing)|horses)\b/i }, { topic: 'cycling', kind: 'nature', says: /\b(?:cycling|bicycles?|(?<!motor.?)(?<!quad.?)bike (?:ride|tour|hire)s?|mountain bik(?:e|es|ing))\b/i }, { topic: 'camping', kind: 'nature', says: /\b(?:camping|glamping|go camp)\b/i },
  { topic: 'rock climbing', kind: 'nature', says: /\b(?:rock.?climbing|abseiling)\b/i }, { topic: 'caves', kind: 'nature', says: /\bcav(?:es?|ing)\b/i }, { topic: 'canopy walk', kind: 'nature', says: /\bcanopy walk(?:way)?s?\b/i }, { topic: 'safari', kind: 'nature', says: /\b(?:safaris?|game drives?)\b/i }, { topic: 'stargazing', kind: 'nature', says: /\bstar.?gazing\b/i },
  { topic: 'live music', kind: 'nightlife', says: /\b(?:live (?:music|band)s?|highlife)\b/i }, { topic: 'bonfire', kind: 'nightlife', says: /\b(?:bon|camp).?fires?\b/i }, { topic: 'karaoke', kind: 'nightlife', says: /\bkaraoke\b/i },
  { topic: 'quad bikes', kind: 'play', says: /\b(?:quad.?(?:bik(?:e|es|ing))|atvs?)\b/i }, { topic: 'zip line', kind: 'play', says: /\bzip.?lin(?:e|es|ing)\b/i }, { topic: 'paintball', kind: 'play', says: /\bpaint.?ball(?:ing)?\b/i }, { topic: 'go-karting', kind: 'play', says: /\bgo.?kart(?:s|ing)?\b/i }, { topic: 'archery', kind: 'play', says: /\barchery\b/i }, { topic: 'zorbing', kind: 'play', says: /\bzorb(?:s|ing)?\b/i },
  { topic: 'yoga', kind: null, says: /\byoga\b/i }, { topic: 'massage', kind: null, says: /\b(?:massages?|spa day)\b/i }, { topic: 'photo shoot', kind: null, says: /\bphoto.?shoots?\b/i }
]
/** Said of a thing somebody doesn't want */
const NOT_WANTED = /\b(?:no|not|nor|never|nothing|without|cannot|cant|dont|wont|\w+n't|hates?|dislik\w+|afraid|scared|allerg\w*|avoid|instead of|rather than|except|other than|apart from|skip\w*|leave out|too (?:old|young|tired)|(?:tired|bored|sick) of|unable|(?:is|are) out)\b/i
/** A no that isn't one */
const KEEN = /\b(?:can't|cant|cannot|can not) wait\b|\bnot only\b|\bno problem\b/gi
/**
 * The parts of a text that ask for something, and the things on that list
 * they ask for. From a "no" on, the rest of the
 * sentence asks for nothing: it can say no to a whole list. That loses a wish
 * now and then, and never makes one.
 */
export const wantedIn = (text: string): string[] =>
  flat(text.replace(/\n/g, '. ')).replace(KEEN, ' ').split(/[.;!?]|\bbut\b/i).flatMap((sentence) => {
    const parts = sentence.split(',')
    const no = parts.findIndex(p => NOT_WANTED.test(p))
    return no < 0 ? parts : parts.slice(0, no)
  })
export const topicsIn = (text: string) => {
  const asks = wantedIn(text)
  return WISH_TOPICS.filter(t => asks.some(p => t.says.test(p))).map(t => t.topic)
}
/** What a search that found nothing was for: things on our list, or `OTHER`. Never a word of it */
export const askTopics = (query: unknown): string[] => {
  if (typeof query !== 'string' || !query.trim()) return []
  const on = topicsIn(query.slice(0, 200))
  return on.length ? on : [OTHER]
}
/** Whether something on sale answers a topic, by its name alone: a description can mention a waterfall you only drive past */
export const answeredBy = (topic: string, sold: Array<{ name: string }>) => {
  const says = WISH_TOPICS.find(t => t.topic === topic)?.says
  return !!says && sold.some(e => says.test(e.name))
}
/** The kind a topic is, when the list says; a person chooses it otherwise */
export const kindOfTopic = (topic: string, kinds: string[]): string | null => {
  const k = WISH_TOPICS.find(t => t.topic === topic)?.kind
  return k && kinds.includes(k) ? k : null
}

/** One thing guests want that nothing on sale answers. A side fewer than enough people share is 0: it could be one guest's booking */
export interface Wanted { topic: string, asks: number, wishes: number }
/**
 * Things enough guests looked for, or enough wished for, the most wanted
 * first. The two aren't added up: one guest can do both. The rest are only
 * counted, and what is on sale is in neither (D500).
 */
export function wantedOf(asks: Array<{ topic: string, people: number }>, wishes: Array<{ topic: string, people: number }>, askedBy: number, sold: (topic: string) => boolean): { wanted: Wanted[], fewer: number, other: number } {
  const of = (rows: typeof asks, topic: string) => rows.find(r => r.topic === topic)?.people ?? 0
  const enough = (n: number) => n >= askedBy ? n : 0
  const all = WISH_TOPICS.filter(t => of(asks, t.topic) + of(wishes, t.topic) > 0 && !sold(t.topic)).map(t => ({ topic: t.topic, asks: enough(of(asks, t.topic)), wishes: enough(of(wishes, t.topic)) }))
  const wanted = all.filter(w => w.asks || w.wishes)
  return { wanted: wanted.sort((a, b) => b.asks + b.wishes - a.asks - a.wishes || a.topic.localeCompare(b.topic)), fewer: all.length - wanted.length, other: of(asks, OTHER) }
}
/** Why a wanted thing is a lead. It is said from three people up */
export const wantedWhy = (w: Wanted) => [w.asks ? `${w.asks} guests looked for it and found nothing` : '', w.wishes ? `${w.wishes} guests wished for it when they booked` : ''].filter(Boolean).join(', and ') + '.'
/** Why an occasion that isn't open yet is one */
export const interestWhy = (occasion: string, n: number) => `${n} guests asked to be told when ${occasion} opens. It needs things to do.`
export const interestName = (occasion: string) => `Things to do for ${occasion}`.slice(0, ATLAS_TEXT.name)
export const topicName = (topic: string) => topic.replace(/^\p{L}/u, c => c.toUpperCase())

/** Whether we have one already, by the same name */
export const alreadyHave = (name: string, names: string[]) => names.some(n => nameKey(n) === nameKey(name))
/** The one in the atlas most like it, when it is as much alike as the atlas asks about: a person says whether they are one */
export function mostLike(name: string, names: string[], alikePercent: number): string | null {
  const [best] = names.map(n => ({ n, by: namesAlike(n, name) })).filter(x => x.by >= alikePercent).sort((a, b) => b.by - a.by)
  return best?.n ?? null
}

/* ---------- A lead ---------- */
export const LEAD_SIDES = { page: 'From a page', guests: 'From guests', desk: 'From a desk outside the app' } as const
export type LeadSide = keyof typeof LEAD_SIDES
export const LEAD_NOS = { have_it: 'We have it already', not_there: 'It isn\'t there any more', not_for_us: 'Not for us' } as const
export type LeadNo = keyof typeof LEAD_NOS

/** Whose word it is that a page says so: our code found it there, or a desk outside the app says it did */
export const quotedBy = (side: string) => side === 'desk' ? 'The desk quotes the page' : 'The page says'
/** What an entry says of a lead somebody said yes to: why, and the page's own words */
export const leadAbout = (l: { side: string, why: string, quote: string | null, place: string | null }) => [l.why, l.quote ? `${quotedBy(l.side)}: "${l.quote}"` : '', l.place ? `Where: ${l.place}` : ''].filter(Boolean).join('\n').slice(0, ATLAS_TEXT.about)

/** What a month's report says. Kept as it was made: asks are deleted after their days */
export interface LeadReport {
  proposed: Record<LeadSide, number>
  accepted: number
  declined: number
  unmet: Wanted[]
  /** Things fewer people asked for: how many, never what */
  fewer: number
  /** How many looked for something that isn't on our list */
  other: number
  /** How many people were enough when it was made */
  askedBy: number
  /** Occasions that aren't open, and how many asked to be told */
  interest: Array<{ occasion: string, people: number }>
}
export const proposedInAll = (r: Pick<LeadReport, 'proposed'>) => Object.values(r.proposed).reduce((a, b) => a + b, 0)
