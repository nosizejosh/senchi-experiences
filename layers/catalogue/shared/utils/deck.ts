/**
 * Keep or skip (#111, D40): the deck of ideas for building your own day.
 * Pure functions, so the page, the tests and later the shared deck for
 * groups (D31) agree on which cards there are, in which order, and what a
 * set of decisions becomes in the planner. docs/code/27-planner.md
 */
import { planPath } from '../../../themes/shared/utils/occasionAddress'
import type { StopKind } from './dayLayout'
import { DECK_DEFAULTS } from './plannerDefaults'

/** What a kind of stop is called on a card and in the list */
export const KIND_WORD: Record<StopKind, string> = { experience: 'Experience', meal: 'Food', day_pass: 'Day pass', stay_night: 'Your night', transfer: 'Getting there', add_on: 'Extra' }
/** The list view's order of kinds */
export const KIND_ORDER: StopKind[] = ['transfer', 'experience', 'meal', 'day_pass', 'stay_night', 'add_on']

/** The most cards in a deck: System → Planner's (10 by default, #661, D275), sent with the page */
const DECK_MAX = DECK_DEFAULTS.deckMax

type Photo = { src: string, alt: string, credit?: string }

/** One of the occasion's own stops, as GET /api/themes/:slug gives it (drafts included, unpriced) */
export interface DeckBundleStop {
  product: string
  label: string
  booking?: string
  kind: StopKind | null
  partnerName: string | null
  guestPricePesewas: number | null
  /** A stay whose weekend or peak nights cost more (#209) */
  priceFrom?: boolean
  priceBasis: string | null
  durationMinutes: number | null
  photo?: Photo | null
}
/** A published product, as GET /api/experiences gives it */
export interface DeckOption {
  slug: string
  name: string
  kind: StopKind | null
  partnerName: string
  guestPricePesewas: number | null
  /** A stay whose weekend or peak nights cost more (#209) */
  priceFrom?: boolean
  priceBasis: string
  durationMinutes: number | null
  maxGuests?: number | null
  bookingMode?: string
  included?: string[]
  excluded?: string[]
  photo?: Photo | null
  /** From guests who went, once enough have (#774, D464) */
  rating?: { average: number, count: number } | null
  photos?: Photo[]
}

export interface DeckCard {
  slug: string
  name: string
  kind: StopKind | null
  /** null while the partner is still being signed up (a draft): "to confirm" */
  partnerName: string | null
  guestPricePesewas: number | null
  /** A stay whose weekend or peak nights cost more (#209) */
  priceFrom?: boolean
  priceBasis: string | null
  durationMinutes: number | null
  maxGuests: number | null
  /** instant, on_request or quote */
  booking: string | null
  included: string[]
  excluded: string[]
  photo: Photo | null
  /** From guests who went, once enough have (#774, D464) */
  rating?: { average: number, count: number } | null
  /** Part of the occasion's ready-made plan */
  fromOccasion: boolean
  /** A published product with its own page */
  published: boolean
}

export interface BuildDeckInput {
  bundle: DeckBundleStop[]
  options: DeckOption[]
  /** The occasion has a stay (a trip): other stays aren't offered, the planner picks the best one */
  max?: number
}

/**
 * The cards, in order: the occasion's own stops first (published ones in the
 * occasion's order, then those still being set up: they can still be quoted,
 * "to confirm"), then other
 * published things to do, by kind (getting there, experiences, food, day
 * passes, extras). Other stays aren't cards: the planner offers the night
 * that fits the group (#207). At most DECK_MAX.
 */
export function buildDeck({ bundle, options, max = DECK_MAX }: BuildDeckInput): DeckCard[] {
  const bySlug = new Map(options.map(o => [o.slug, o]))
  const own: DeckCard[] = bundle.map((b) => {
    const o = bySlug.get(b.product)
    return {
      slug: b.product,
      name: o?.name ?? b.label,
      kind: o?.kind ?? b.kind,
      partnerName: o?.partnerName ?? b.partnerName ?? null,
      guestPricePesewas: o?.guestPricePesewas ?? b.guestPricePesewas ?? null,
      ...(o?.priceFrom ?? b.priceFrom ? { priceFrom: true } : {}),
      priceBasis: o?.priceBasis ?? b.priceBasis ?? null,
      durationMinutes: o?.durationMinutes ?? b.durationMinutes ?? null,
      maxGuests: o?.maxGuests ?? null,
      booking: o?.bookingMode ?? b.booking ?? null,
      included: o?.included ?? [],
      excluded: o?.excluded ?? [],
      photo: o?.photo ?? b.photo ?? null,
      rating: o?.rating ?? null,
      fromOccasion: true,
      published: !!o
    }
  })
  // Ready to book first, then the ones still being set up, each in the occasion's order
  own.sort((a, b) => Number(b.published) - Number(a.published))
  const taken = new Set(own.map(c => c.slug))
  const rank = (k: StopKind | null) => {
    const i = KIND_ORDER.indexOf(k ?? 'experience')
    return i < 0 ? KIND_ORDER.length : i
  }
  const more: DeckCard[] = options
    .filter(o => !taken.has(o.slug) && o.kind !== 'stay_night')
    .map((o, i) => ({ o, i }))
    .sort((a, b) => rank(a.o.kind) - rank(b.o.kind) || a.i - b.i)
    .map(({ o }) => ({
      slug: o.slug,
      name: o.name,
      kind: o.kind,
      partnerName: o.partnerName,
      guestPricePesewas: o.guestPricePesewas,
      ...(o.priceFrom ? { priceFrom: true } : {}),
      priceBasis: o.priceBasis,
      durationMinutes: o.durationMinutes,
      maxGuests: o.maxGuests ?? null,
      booking: o.bookingMode ?? null,
      included: o.included ?? [],
      excluded: o.excluded ?? [],
      photo: o.photo ?? null,
      rating: o.rating ?? null,
      fromOccasion: false,
      published: true
    }))
  return [...own, ...more].slice(0, max)
}

/** Decisions on the deck, saved on the phone */
export interface DeckState { kept: string[], skipped: string[] }

/** Keep only decisions about cards that are still in the deck, each once, kept winning over skipped */
export function cleanDeckState(state: Partial<DeckState> | null | undefined, cards: DeckCard[]): DeckState {
  const known = new Set(cards.map(c => c.slug))
  const list = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string' && known.has(s)) : [])
  const kept = [...new Set(list(state?.kept))]
  const skipped = [...new Set(list(state?.skipped))].filter(s => !kept.includes(s))
  return { kept, skipped }
}

/** The cards still to decide, in deck order */
export const undecided = (cards: DeckCard[], s: DeckState) => cards.filter(c => !s.kept.includes(c.slug) && !s.skipped.includes(c.slug))

/** A decision on one card; deciding again moves it */
export function decide(s: DeckState, slug: string, keep: boolean): DeckState {
  const kept = s.kept.filter(x => x !== slug)
  const skipped = s.skipped.filter(x => x !== slug)
  return keep ? { kept: [...kept, slug], skipped } : { kept, skipped: [...skipped, slug] }
}

/** Put a card back in the deck */
export const undecide = (s: DeckState, slug: string): DeckState => ({ kept: s.kept.filter(x => x !== slug), skipped: s.skipped.filter(x => x !== slug) })

/**
 * The planner's address for what was kept (docs/code/27-planner.md, "From the
 * Stays door"): kept stops in deck order as `with`, a kept stay as `stay`,
 * plus the date, group and nights. The planner prices them with the quote
 * engine; nothing here carries an amount.
 */
export function planLink(theme: string, cards: DeckCard[], s: DeckState, when: { date: string, guests: number, nights?: number }): string {
  const kept = cards.filter(c => s.kept.includes(c.slug))
  const stay = kept.find(c => c.kind === 'stay_night')
  const rest = kept.filter(c => c !== stay).map(c => c.slug)
  const q = new URLSearchParams()
  if (stay) q.set('stay', stay.slug)
  if (rest.length) q.set('with', rest.join(','))
  q.set('date', when.date)
  q.set('guests', String(when.guests))
  if (stay && when.nights) q.set('nights', String(when.nights))
  return `${planPath(theme)}?${q.toString()}`
}

/** "2 hours", "90 minutes", "5 hours 30 minutes" */
export function durationWords(minutes: number | null | undefined): string | null {
  if (!minutes || minutes <= 0) return null
  if (minutes < 120 && minutes % 60) return `${minutes} minutes`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `${h} hour${h === 1 ? '' : 's'}${m ? ` ${m} minutes` : ''}`
}

/** How the stop confirms, in a line */
export function confirmWords(c: Pick<DeckCard, 'booking' | 'published'>): string {
  if (!c.published) return "Still being set up with the partner: I'll confirm it and its price."
  if (c.booking === 'instant') return 'Confirmed when you book.'
  if (c.booking === 'quote') return 'The partner prices it for your group.'
  return 'The partner confirms the date.'
}
