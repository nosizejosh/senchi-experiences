/**
 * Stays that fit the trip (#207, D46): ranks the published stays for an
 * occasion, a group, the nights and what the guest asked for (spend, feel),
 * and puts units at one place together when no single stay sleeps the whole
 * group (Senchi's flats for a team of 10). Pure and unit-tested
 * (tests/unit/catalogue/stay-suggest.test.ts); the server feeds it database
 * rows and prices each option with the quote engine, so no amount comes
 * from here.
 *
 * How an option scores (higher first; ties go to the lower price). The
 * points are a setting, not code (#216): `SuggestWeights`, with the defaults
 * below, edited by a sys-admin in System → Suggestions and passed in by the
 * server. Each option carries its breakdown, so the page can show why.
 * - suits the occasion (and nobody squeezed in): +occasion; the occasion's own stay: +ownPick
 * - the feel asked for (quiet, lively): +feelMatch; the opposite feel: −feelOpposite
 * - the spend asked for: +spendMatch on the band, +spendBelow a band below (not
 *   when asking for a treat), −spendAbove for each band above
 * - beds left empty (counting what each unit suits, not squeezes): −emptyBed
 *   each, up to emptyBedCap beds; each extra unit to put together: −extraUnit
 * - a unit holding more than it suits (two in a studio for one): −tight, and
 *   it says "tight for two" (#214)
 * - the host's own stay: +hostOwn; a stay that confirms on request: −onRequest
 * - with no band set on a stay, the price a guest a night decides it:
 *   up to bandLightUpTo is light, up to bandMiddleUpTo middle, above that a treat
 * A stay whose minimum nights for that arrival day is more than the trip has
 * is left out (#215). Without a spend or feel, only the occasion, the fit and
 * the price decide.
 */

export type StayBand = 'light' | 'middle' | 'treat'

/** The points the ranking gives (#216). Every value is a whole number of points, 0 to 20, except the band limits in pesewas */
export interface SuggestWeights {
  occasion: number
  ownPick: number
  feelMatch: number
  feelOpposite: number
  spendMatch: number
  spendBelow: number
  spendAbove: number
  emptyBed: number
  emptyBedCap: number
  extraUnit: number
  tight: number
  hostOwn: number
  onRequest: number
  bandLightUpTo: number
  bandMiddleUpTo: number
}

export const DEFAULT_WEIGHTS: SuggestWeights = {
  occasion: 3, ownPick: 2, feelMatch: 3, feelOpposite: 3, spendMatch: 3, spendBelow: 1, spendAbove: 3,
  emptyBed: 1, emptyBedCap: 4, extraUnit: 1, tight: 2, hostOwn: 1, onRequest: 1,
  bandLightUpTo: 40_000, bandMiddleUpTo: 90_000
}

/** What each weight means, in the words the settings page shows */
export const WEIGHT_LABELS: Record<keyof SuggestWeights, string> = {
  occasion: 'Made for the occasion',
  ownPick: 'The occasion\'s own stay',
  feelMatch: 'The feel asked for (quiet, lively)',
  feelOpposite: 'The opposite feel (minus)',
  spendMatch: 'The spend asked for',
  spendBelow: 'A band cheaper than asked',
  spendAbove: 'Each band dearer than asked (minus)',
  emptyBed: 'Each empty bed (minus)',
  emptyBedCap: 'Most empty beds counted',
  extraUnit: 'Each extra unit put together (minus)',
  tight: 'A unit holding more than it suits (minus)',
  hostOwn: 'The host\'s own stay',
  onRequest: 'Confirms on request (minus)',
  bandLightUpTo: 'Light up to (pesewas a guest a night)',
  bandMiddleUpTo: 'Middle up to (pesewas a guest a night)'
}

/** Saved weights over the defaults: anything missing or out of range falls back (#216) */
export function mergeWeights(saved: unknown): SuggestWeights {
  const out = { ...DEFAULT_WEIGHTS }
  if (!saved || typeof saved !== 'object') return out
  for (const k of Object.keys(DEFAULT_WEIGHTS) as Array<keyof SuggestWeights>) {
    const v = (saved as Record<string, unknown>)[k]
    const band = k === 'bandLightUpTo' || k === 'bandMiddleUpTo'
    if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= (band ? 10_000_000 : 20)) out[k] = v
  }
  if (out.bandMiddleUpTo < out.bandLightUpTo) out.bandMiddleUpTo = out.bandLightUpTo
  return out
}
export type StayFeel = 'quiet' | 'lively' | 'romantic' | 'family' | 'group' | 'solo' | 'work'

/** What a stay suits, set per stay in the back office (product.stay_fit) */
export interface StayFit {
  /** Occasion slugs it suits */
  suits?: string[]
  feel?: StayFeel[]
  band?: StayBand
  /** Units at one place that can be booked together for a group share this key */
  together?: string | null
  /** How many it suits, when fewer than it sleeps: a studio sleeps 2 but suits 1 (#214) */
  comfortableFor?: number
  /** Adults only (#866, D375): left out when children are coming */
  adultsOnly?: true
  /** Cots it has: 0 none; absent, nobody has said */
  cots?: number
}

export interface StayCandidate {
  slug: string
  name: string
  /** The slug of the stay this one is part of (#274): the same space, so the two are never put together */
  partOf?: string | null
  /** Guests a room (unit) sleeps */
  sleeps: number
  /** Rooms free on every night of the stay; Infinity when the stay confirms on request with no count */
  roomsFree: number
  /** Guest price a room a night, from the pricing engine */
  pricePesewas: number
  onRequest: boolean
  own: boolean
  fit: StayFit | null
  /** The fewest nights it takes for this arrival day (#215); a stay that needs more than the trip has is left out */
  minNights?: number
}

export interface StayAsk {
  occasion: string | null
  guests: number
  nights: number
  spend?: StayBand | null
  feel?: 'quiet' | 'lively' | null
  /** The occasion's own stay, if it has one */
  prefer?: string | null
}

export interface StayPick {
  slug: string
  rooms: number
  guests: number
}

/** The same rooms in any order are the same option: a link may name them another way round (#867) */
export const sameRooms = (key: string) => key.split('+').sort().join('+')

export interface StayOption {
  /** Stable key, e.g. "senchi-f1+senchi-f2" */
  key: string
  picks: StayPick[]
  /** Beds across the picks */
  sleeps: number
  /** Rooms × nights × price; the server replaces it with the quote engine's total */
  estimatePesewas: number
  score: number
  /** Short reasons, in the guide's voice */
  why: string[]
  /** A unit holds more than it suits: still bookable, but tight (#214) */
  tight: boolean
  /** Where the score came from, for System → Suggestions (#216) */
  breakdown: Array<{ label: string, points: number }>
}

const BANDS: StayBand[] = ['light', 'middle', 'treat']
const OPPOSITE: Record<'quiet' | 'lively', StayFeel> = { quiet: 'lively', lively: 'quiet' }
const MAX_ROOMS_EACH = 6
const MAX_COMBOS = 5000

/** The band from the price a guest a night, when the stay doesn't set one */
export function bandOf(c: Pick<StayCandidate, 'pricePesewas' | 'sleeps' | 'fit'>, w: SuggestWeights = DEFAULT_WEIGHTS): StayBand {
  if (c.fit?.band) return c.fit.band
  const each = c.pricePesewas / Math.max(1, c.sleeps)
  return each <= w.bandLightUpTo ? 'light' : each <= w.bandMiddleUpTo ? 'middle' : 'treat'
}

/** Guests into rooms, biggest rooms first, each room as full as it can be */
export function splitGuests(rooms: Array<{ slug: string, sleeps: number }>, guests: number): StayPick[] {
  const order = [...rooms].sort((a, b) => b.sleeps - a.sleeps)
  const picks = new Map<string, StayPick>()
  let left = guests
  for (const r of order) {
    const g = Math.min(r.sleeps, Math.max(left, 0))
    left -= g
    const p = picks.get(r.slug) ?? { slug: r.slug, rooms: 0, guests: 0 }
    p.rooms += 1
    p.guests += g
    picks.set(r.slug, p)
  }
  // Keep the caller's order of stays
  return [...new Set(rooms.map(r => r.slug))].map(s => picks.get(s)!).filter(p => p.guests > 0)
}

const WORD = ['no one', 'one', 'two', 'three', 'four', 'five', 'six']
const suits = (c: StayCandidate) => Math.min(c.sleeps, Math.max(1, c.fit?.comfortableFor ?? c.sleeps))

function scoreOf(units: StayCandidate[], picks: StayPick[], ask: StayAsk, cheapest: number, w: SuggestWeights): { score: number, why: string[], estimate: number, tight: boolean, breakdown: Array<{ label: string, points: number }> } {
  const nights = Math.max(1, ask.nights)
  const used = picks.map(p => ({ p, c: units.find(u => u.slug === p.slug)! }))
  const sleeps = used.reduce((n, { p, c }) => n + p.rooms * c.sleeps, 0)
  const estimate = used.reduce((n, { p, c }) => n + p.rooms * c.pricePesewas * nights, 0)
  const rooms = used.reduce((n, { p }) => n + p.rooms, 0)
  const why: string[] = []
  const breakdown: Array<{ label: string, points: number }> = []
  let score = 0
  const add = (label: string, points: number) => {
    if (!points) return
    score += points
    breakdown.push({ label, points })
  }
  const all = <T>(f: (c: StayCandidate) => T) => used.every(({ c }) => f(c))
  const any = <T>(f: (c: StayCandidate) => T) => used.some(({ c }) => f(c))

  // Two in a studio for one: allowed, but tight (#214); a squeezed stay doesn't count as made for the trip
  const squeezed = used.filter(({ p, c }) => Math.ceil(p.guests / p.rooms) > suits(c))
  const madeFor = !!ask.occasion && !squeezed.length && all(c => c.fit?.suits?.includes(ask.occasion!))
  if (madeFor) add(WEIGHT_LABELS.occasion, w.occasion)
  if (ask.prefer && used.length === 1 && used[0]!.c.slug === ask.prefer) add(WEIGHT_LABELS.ownPick, w.ownPick)
  if (ask.feel) {
    if (all(c => c.fit?.feel?.includes(ask.feel!))) {
      add(WEIGHT_LABELS.feelMatch, w.feelMatch)
      why.push(ask.feel === 'quiet' ? 'Quiet' : 'Lively')
    }
    else if (any(c => c.fit?.feel?.includes(OPPOSITE[ask.feel!]))) add('The opposite feel', -w.feelOpposite)
  }
  if (ask.spend) {
    const want = BANDS.indexOf(ask.spend)
    const have = Math.max(...used.map(({ c }) => BANDS.indexOf(bandOf(c, w))))
    if (have === want) add(WEIGHT_LABELS.spendMatch, w.spendMatch)
    // Asking for a treat, cheaper is no plus
    else if (have === want - 1 && ask.spend !== 'treat') add(WEIGHT_LABELS.spendBelow, w.spendBelow)
    else if (have > want) add(`${have - want} ${have - want > 1 ? 'bands' : 'band'} dearer than asked`, -w.spendAbove * (have - want))
  }
  // Empty beds count what each unit suits, so a studio for one isn't "a bed short" of a flat for two
  const comfy = used.reduce((n, { p, c }) => n + p.rooms * suits(c), 0)
  const empty = Math.min(w.emptyBedCap, Math.max(0, comfy - ask.guests))
  if (empty) add(`${empty} empty ${empty > 1 ? 'beds' : 'bed'}`, -w.emptyBed * empty)
  if (squeezed.length) add('Tight', -w.tight * squeezed.length)
  if (used.length > 1) add(`${used.length - 1} more ${used.length > 2 ? 'units' : 'unit'} put together`, -w.extraUnit * (used.length - 1))
  if (all(c => c.own)) add(WEIGHT_LABELS.hostOwn, w.hostOwn)
  if (any(c => c.onRequest)) add('Confirms on request', -w.onRequest)

  // Why, in a few words
  // The names are on the cards already
  if (used.length > 1) why.push(`Sleeps all ${ask.guests} between them`)
  else why.push(ask.guests === 1 ? (suits(used[0]!.c) === 1 ? 'Just right for one' : `Sleeps ${sleeps}`) : rooms > 1 ? `${rooms} rooms sleep all ${ask.guests}` : `Sleeps ${sleeps}`)
  if (estimate <= cheapest) why.push(ask.spend === 'light' ? 'The lightest price I have' : 'The lowest price that fits')
  if (madeFor) why.push('Made for this kind of trip')
  for (const { p, c } of squeezed) {
    const n = Math.ceil(p.guests / p.rooms)
    const tight = `best for ${WORD[suits(c)] ?? suits(c)}, tight for ${WORD[n] ?? n}`
    // One stay: say it in place of "Sleeps 2"; units put together: name the tight one
    const at = why.findIndex(w => w.startsWith('Sleeps') || w.includes('rooms sleep'))
    if (used.length === 1 && at >= 0) why[at] = tight.charAt(0).toUpperCase() + tight.slice(1)
    else why.push(`${c.name} is ${tight}`)
  }
  return { score, why, estimate, tight: squeezed.length > 0, breakdown }
}

/**
 * Ranks the stays that can sleep the group on every night. Each stay on its
 * own (as many of its rooms as the group needs), and for each `together`
 * place the smallest set of its units that sleeps everyone.
 */
export function suggestStays(candidates: StayCandidate[], ask: StayAsk, limit = 5, weights: SuggestWeights = DEFAULT_WEIGHTS): StayOption[] {
  const guests = Math.max(1, Math.floor(ask.guests))
  const usable = candidates.filter(c => c.sleeps > 0 && c.roomsFree > 0 && c.pricePesewas >= 0 && (c.minNights ?? 1) <= Math.max(1, ask.nights))
  const found = new Map<string, StayPick[]>()

  // One stay: enough of its rooms for everyone
  for (const c of usable) {
    const rooms = Math.ceil(guests / c.sleeps)
    if (rooms > c.roomsFree || rooms > MAX_ROOMS_EACH) continue
    found.set(c.slug, splitGuests(Array.from({ length: rooms }, () => c), guests))
  }

  // Units at one place put together: every set that sleeps everyone with no unit to spare
  const places = new Map<string, StayCandidate[]>()
  for (const c of usable) if (c.fit?.together) places.set(c.fit.together, [...(places.get(c.fit.together) ?? []), c])
  for (const units of places.values()) {
    if (units.length < 2) continue
    const limits = units.map(u => Math.min(Number.isFinite(u.roomsFree) ? u.roomsFree : MAX_ROOMS_EACH, MAX_ROOMS_EACH))
    const counts = units.map(() => 0)
    let tried = 0
    const walk = (i: number) => {
      if (tried++ > MAX_COMBOS) return
      if (i === units.length) {
        const beds = counts.reduce((n, k, j) => n + k * units[j]!.sleeps, 0)
        if (beds < guests || counts.filter(k => k > 0).length < 2) return
        // A whole and one of its own parts are the same space (#274): one or the other
        if (units.some((u, j) => counts[j]! > 0 && u.partOf && units.some((w, k) => counts[k]! > 0 && w.slug === u.partOf))) return
        // No room to spare: taking any one room away leaves someone without a bed
        if (counts.some((k, j) => k > 0 && beds - units[j]!.sleeps >= guests)) return
        const rooms = units.flatMap((u, j) => Array.from({ length: counts[j]! }, () => u))
        const picks = splitGuests(rooms, guests)
        found.set(picks.map(p => p.slug).join('+'), picks)
        return
      }
      for (let k = 0; k <= limits[i]!; k++) {
        counts[i] = k
        walk(i + 1)
      }
      counts[i] = 0
    }
    walk(0)
  }

  const estimates = [...found.values()].map(picks => picks.reduce((n, p) => n + p.rooms * usable.find(c => c.slug === p.slug)!.pricePesewas, 0) * Math.max(1, ask.nights))
  const cheapest = Math.min(...estimates)
  return [...found.entries()]
    .map(([key, picks]) => {
      const s = scoreOf(usable, picks, { ...ask, guests }, cheapest, weights)
      return { key, picks, sleeps: picks.reduce((n, p) => n + p.rooms * usable.find(c => c.slug === p.slug)!.sleeps, 0), estimatePesewas: s.estimate, score: s.score, why: s.why, tight: s.tight, breakdown: s.breakdown }
    })
    .sort((a, b) => b.score - a.score || a.estimatePesewas - b.estimatePesewas || a.key.localeCompare(b.key))
    .slice(0, limit)
}
