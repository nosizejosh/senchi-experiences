/**
 * What the guide's pages say and are given (#1128, D514 to D516), shared with
 * the server; unit-tested in tests/unit/field/guide.test.ts. What decides
 * whether a place is on it is guideFacts.ts, and hearing what somebody wants
 * is guideHear.ts: a phone downloads neither with a page.
 */
import type { AtlasStage } from './atlas'

/** A town as the map already has it: public, and never the place itself */
export interface GuideTown { name: string, lat: number, lng: number }

/* ---- what it says ---- */

/** How a kind is asked about, and how two sentences say it: "I know four places on the water", "the closest I have for a day on the water" */
export const GUIDE_KINDS: Record<string, { name: string, says: string, closest: string }> = {
  water: { name: 'On the water', says: 'on the water', closest: 'a day on the water' },
  craft: { name: 'Making something', says: 'where you make something', closest: 'making something' },
  food: { name: 'Eating well', says: 'to eat well', closest: 'eating well' },
  farm: { name: 'On a farm', says: 'on a farm', closest: 'a day on a farm' },
  culture: { name: 'Stories and customs', says: 'for stories and customs', closest: 'stories and customs' },
  nature: { name: 'Somewhere quiet', says: 'to be quiet', closest: 'somewhere quiet' },
  nightlife: { name: 'A night out', says: 'for a night out', closest: 'a night out' },
  play: { name: 'Something to play', says: 'to play', closest: 'something to play' },
  stay: { name: 'Somewhere to stay', says: 'to stay', closest: 'somewhere to stay' }
}
export const GUIDE_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** How far a place has come, as a guest reads it: Found, Checked, Tried, Bookable */
export const GUIDE_STEPS = ['Found', 'Checked', 'Tried', 'Bookable'] as const
const STEPS_DONE: Record<AtlasStage, number> = { heard: 0, located: 1, verified: 2, tried: 3, bookable: 4 }
export const guideStepsDone = (stage: AtlasStage) => STEPS_DONE[stage]
export function guideSteps(done: number, triedOn: string | null): string {
  if (done >= 4) return triedOn ? `All the way. I tried it myself on ${dayWords(triedOn)}.` : 'All the way.'
  if (done === 3) return 'I\'ve tried it myself and it\'s good. I\'m getting it ready to book.'
  return done === 2 ? 'I\'ve checked it with the people who run it. Next I go myself, before anyone pays for it.' : 'I\'ve found it and I know who runs it. Next I check it with them, then I go myself.'
}
/** The same in a few words, on a card */
export const guideStepLine = (done: number) => done === 3 ? 'I\'ve tried it. It\'s nearly ready to book.' : done === 2 ? 'I\'ve checked it, and I go myself next.' : 'I\'ve found it, and I check it next.'
const dayWords = (iso: string) => { const [y, m, d] = iso.split('-').map(Number) as [number, number, number]; return `${d} ${GUIDE_MONTHS[m - 1]} ${y}` }

/** "4 places on the water": how many, in words up to ten */
const SMALL = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
export const countWords = (n: number) => SMALL[n] ?? String(n)
export const placesWords = (n: number) => `${countWords(n)} ${n === 1 ? 'place' : 'places'}`

/** "4 of us", on a chip */
export const guideWho = (n: number) => n === 1 ? 'Just me' : `${n} of us`
/** What was asked for: a kind, or a thing by its name. Anything else in an address is nobody's ask */
export interface GuideAsk { kind: string | null, what: string | null }
export const readGuideAsk = (q: Record<string, unknown>, area: Pick<GuideArea, 'kinds' | 'asks'>): GuideAsk => ({
  kind: typeof q.kind === 'string' && (Object.hasOwn(GUIDE_KINDS, q.kind) || area.kinds.some(k => k.key === q.kind)) ? q.kind : null,
  what: typeof q.what === 'string' && area.asks.includes(q.what) ? q.what : null
})
/** What the page answers, in a sentence, and the places under it; `none`: nothing fits, and these are only the closest */
export function guideFound(area: Pick<GuideArea, 'places' | 'kinds'>, ask: GuideAsk): { line: string, note: string | null, none: boolean, places: GuideCard[] } {
  const called = area.kinds.find(k => k.key === ask.kind)?.name
  const k = ask.kind ? GUIDE_KINDS[ask.kind] ?? { says: `for ${called?.toLowerCase() ?? 'that'}`, closest: called?.toLowerCase() ?? 'that' } : null
  const after = ask.what ? `for ${ask.what}` : k?.says ?? 'here'
  const places = ask.what ? area.places.filter(p => p.topics.includes(ask.what!)) : ask.kind ? area.places.filter(p => p.kind === ask.kind) : area.places
  if (places.length) {
    const now = places.filter(p => p.bookable).length
    const all = now === places.length
    const ready = now ? all ? places.length === 1 ? 'You can book it today.' : 'You can book them all today.' : `${countWords(now)[0]!.toUpperCase()}${countWords(now).slice(1)} you can book today.` : places.length === 1 ? 'You can\'t book it yet.' : 'You can\'t book them yet.'
    return { line: `I know ${placesWords(places.length)} ${after}. ${ready}`, note: null, none: false, places }
  }
  const closest = ask.what && ask.kind ? area.places.filter(p => p.kind === ask.kind) : []
  const real = 'I only show places I know are really there.'
  return {
    line: `I don't know anywhere ${after} here yet.`, none: true, places: closest.length ? closest : area.places,
    note: closest.length ? `${real} This is the closest I have for ${k!.closest}.` : area.places.length ? `${real} These are the ones I know.` : real
  }
}

/** The sentence somebody ticks: one message, and it names texts, or none may go by text (D339) */
export const guideConsentSentence = (title: string) => `Message me once, on WhatsApp, by text or by email, when ${title} can be booked. I can stop it at any time.`
/** How long the words written for guests may be */
export const GUIDE_TEXT = { title: 80, lead: 220, story: 1500, howLong: 60, photoAlt: 160 } as const
/** What a tip starts with on WhatsApp: TIP, for whoever reads tips (D507), and room for a name */
export const GUIDE_TIP_WORDS = 'TIP '

/* ---- what the pages are given ---- */

export interface GuidePhoto { src: string, alt: string, credit?: string, /** Its own widths, when it is one of ours */ own?: true }
export interface GuideCard { slug: string, title: string, lead: string, kind: string, kindName: string, town: string | null, bookable: boolean, steps: number, howLong: string | null, photo: GuidePhoto | null, /** The experience to book; null until it can be */ book: string | null, /** Things asked for by name that its words answer: fishing */ topics: string[], /** The server's signature over the sentence beside its tick; null once it can be booked */ token: string | null }
export interface GuideAreaLink { slug: string, name: string, places: number, bookable: number }
export interface GuideArea {
  slug: string, name: string, /** "Akosombo": what it is asked about by */ near: string
  places: GuideCard[], kinds: Array<{ key: string, name: string, places: number }>, others: GuideAreaLink[]
  /** Where a place joins a day; null while no occasion can be booked */
  plan: string | null, readAt: string
  /** What can be asked for by name, so a page never says back words a link made up */
  asks: string[]
  /** Towns for the glows, and the public places for the pins */
  map: { towns: Array<GuideTown & { places: string[] }>, pins: Array<{ slug: string, lat: number, lng: number }> }
}
export interface GuideStory extends GuideCard {
  story: string, when: string | null, stepsWords: string, foundBy: string | null
  area: { slug: string, name: string }
  /** Its price as its own page says it, once it can be booked */
  price: { guestPricePesewas: number | null, priceFrom: boolean, priceBasis: string } | null
  /** Its booking page says where it is */
  spot: boolean
  near: GuideCard[], plan: string | null, readAt: string
}
export const guidePath = (slug: string) => `/guide/${slug}`
export const guideAreaPath = (slug: string) => `/guide/in/${slug}`
