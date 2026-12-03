/**
 * Stays that fit the trip (#207, D46): ranks the published stays for an
 * occasion, a group, the nights and what the guest asked for (spend, feel),
 * and puts units at one place together when no single stay sleeps the whole
 * group (Senchi's flats for a team of 10). Pure and unit-tested
 * (tests/unit/catalogue/stay-suggest.test.ts); the server feeds it database
 * rows and prices each option with the quote engine, so no amount comes
 * from here.
 *
 * How an option scores (higher first; ties go to the lower price):
 * - suits the occasion (and nobody squeezed in): +3; the occasion's own stay: +2
 * - the feel asked for (quiet, lively): +3; the opposite feel: −3
 * - the spend asked for: +3 on the band, +1 a band below (not when asking for a
 *   treat), −3 for each band above
 * - beds left empty (counting what each unit suits, not squeezes): −1 each,
 *   up to −4; each extra unit to put together: −1
 * - a unit holding more than it suits (two in a studio for one): −2, and it
 *   says "tight for two" (#214)
 * - the host's own stay: +1; a stay that confirms on request: −1
 * A stay whose minimum nights for that arrival day is more than the trip has
 * is left out (#215). Without a spend or feel, only the occasion, the fit and
 * the price decide.
 */

export type StayBand = 'light' | 'middle' | 'treat'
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
}

export interface StayCandidate {
  slug: string
  name: string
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
}

const BANDS: StayBand[] = ['light', 'middle', 'treat']
const OPPOSITE: Record<'quiet' | 'lively', StayFeel> = { quiet: 'lively', lively: 'quiet' }
const MAX_ROOMS_EACH = 6
const MAX_COMBOS = 5000

/** The band from the price a guest a night, when the stay doesn't set one */
export function bandOf(c: Pick<StayCandidate, 'pricePesewas' | 'sleeps' | 'fit'>): StayBand {
  if (c.fit?.band) return c.fit.band
  const each = c.pricePesewas / Math.max(1, c.sleeps)
  return each <= 40_000 ? 'light' : each <= 90_000 ? 'middle' : 'treat'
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

function scoreOf(units: StayCandidate[], picks: StayPick[], ask: StayAsk, cheapest: number): { score: number, why: string[], estimate: number, tight: boolean } {
  const nights = Math.max(1, ask.nights)
  const used = picks.map(p => ({ p, c: units.find(u => u.slug === p.slug)! }))
  const sleeps = used.reduce((n, { p, c }) => n + p.rooms * c.sleeps, 0)
  const estimate = used.reduce((n, { p, c }) => n + p.rooms * c.pricePesewas * nights, 0)
  const rooms = used.reduce((n, { p }) => n + p.rooms, 0)
  const why: string[] = []
  let score = 0
  const all = <T>(f: (c: StayCandidate) => T) => used.every(({ c }) => f(c))
  const any = <T>(f: (c: StayCandidate) => T) => used.some(({ c }) => f(c))

  // Two in a studio for one: allowed, but tight (#214); a squeezed stay doesn't count as made for the trip
  const squeezed = used.filter(({ p, c }) => Math.ceil(p.guests / p.rooms) > suits(c))
  const madeFor = !!ask.occasion && !squeezed.length && all(c => c.fit?.suits?.includes(ask.occasion!))
  if (madeFor) score += 3
  if (ask.prefer && used.length === 1 && used[0]!.c.slug === ask.prefer) score += 2
  if (ask.feel) {
    if (all(c => c.fit?.feel?.includes(ask.feel!))) {
      score += 3
      why.push(ask.feel === 'quiet' ? 'Quiet' : 'Lively')
    }
    else if (any(c => c.fit?.feel?.includes(OPPOSITE[ask.feel!]))) score -= 3
  }
  if (ask.spend) {
    const want = BANDS.indexOf(ask.spend)
    const have = Math.max(...used.map(({ c }) => BANDS.indexOf(bandOf(c))))
    if (have === want) score += 3
    // Asking for a treat, cheaper is no plus
    else if (have === want - 1 && ask.spend !== 'treat') score += 1
    else if (have > want) score -= 3 * (have - want)
  }
  // Empty beds count what each unit suits, so a studio for one isn't "a bed short" of a flat for two
  const comfy = used.reduce((n, { p, c }) => n + p.rooms * suits(c), 0)
  score -= Math.min(4, Math.max(0, comfy - ask.guests))
  if (squeezed.length) score -= 2 * squeezed.length
  score -= rooms - 1 > 0 && used.length > 1 ? used.length - 1 : 0
  if (all(c => c.own)) score += 1
  if (any(c => c.onRequest)) score -= 1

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
  return { score, why, estimate, tight: squeezed.length > 0 }
}

/**
 * Ranks the stays that can sleep the group on every night. Each stay on its
 * own (as many of its rooms as the group needs), and for each `together`
 * place the smallest set of its units that sleeps everyone.
 */
export function suggestStays(candidates: StayCandidate[], ask: StayAsk, limit = 5): StayOption[] {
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
      const s = scoreOf(usable, picks, { ...ask, guests }, cheapest)
      return { key, picks, sleeps: picks.reduce((n, p) => n + p.rooms * usable.find(c => c.slug === p.slug)!.sleeps, 0), estimatePesewas: s.estimate, score: s.score, why: s.why, tight: s.tight }
    })
    .sort((a, b) => b.score - a.score || a.estimatePesewas - b.estimatePesewas || a.key.localeCompare(b.key))
    .slice(0, limit)
}
