/**
 * The treasure trail (#128, D306): what a trail holds, and the checks the
 * editor and the server share. A trail belongs to one product. The host or
 * its partner writes a draft; only the host publishes it, and guests see the
 * published copy. Pure; unit-tested in tests/unit/trails/trail.test.ts.
 * The phone's geometry is in app/lib/trailView.ts, loaded only with the view.
 */
export const TREASURE_KINDS = { story: 'Story', history: 'History', viewpoint: 'Viewpoint', offer: 'Offer' } as const
export type TreasureKind = keyof typeof TREASURE_KINDS
/** walk: the camera may open; boat: never, the stories come as cards (D306) */
export type TrailMode = 'walk' | 'boat'

export interface Treasure {
  /** The editor's own id: what a phone remembers as found */
  id: string
  kind: TreasureKind
  name: string
  /** Shown while it's sealed: what to look for, not what it is */
  hint: string
  /** Always written, so a recording always has its words beside it */
  story: string
  lat: number
  lng: number
  /** By the water's edge: never opens the camera, and closes it nearby (D306) */
  byWater: boolean
  /** Ghana time, both or neither */
  opens: string | null
  closes: string | null
  photo: { src: string, alt: string, credit?: string } | null
  audio: string | null
}
export interface TrailDoc { mode: TrailMode, title: string, intro: string, treasures: Treasure[] }

export const EMPTY_TRAIL: TrailDoc = { mode: 'walk', title: '', intro: '', treasures: [] }
const ID = /^[a-z0-9]{6,12}$/
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/

const httpsLink = (v: string, max = 600) => {
  if (v.length > max) return false
  try {
    return new URL(v).protocol === 'https:'
  }
  catch {
    return false
  }
}
const text = (v: unknown) => typeof v === 'string' ? v.trim() : ''

/**
 * Tidies a trail from the editor, or says what's wrong in plain words. A
 * draft may be incomplete (no title, no treasures yet); a treasure in it must
 * be whole. `trailBlockers()` is what publishing needs on top.
 */
export function cleanTrail (input: unknown, maxTreasures: number): { trail: TrailDoc } | { error: string } {
  const t = (input ?? {}) as Record<string, unknown>
  if (t.mode !== 'walk' && t.mode !== 'boat') return { error: 'Choose a walk or a boat trip' }
  const title = text(t.title)
  const intro = text(t.intro)
  if (title.length > 60) return { error: 'Keep the title under 60 characters' }
  if (intro.length > 400) return { error: 'Keep the introduction under 400 characters' }
  if (!Array.isArray(t.treasures)) return { error: 'Treasures must be a list' }
  if (t.treasures.length > maxTreasures) return { error: `Up to ${maxTreasures} treasures on a trail` }
  const treasures: Treasure[] = []
  for (const [i, raw] of t.treasures.entries()) {
    const x = (raw ?? {}) as Record<string, unknown>
    const at = `Treasure ${i + 1}`
    const id = text(x.id)
    if (!ID.test(id) || treasures.some(o => o.id === id)) return { error: `${at} needs its own id: remove it and add it again` }
    if (typeof x.kind !== 'string' || !Object.hasOwn(TREASURE_KINDS, x.kind)) return { error: `${at}: choose what it is` }
    const name = text(x.name)
    if (name.length < 3 || name.length > 60) return { error: `${at}: give it a name of 3 to 60 characters` }
    const hint = text(x.hint)
    if (hint.length < 3 || hint.length > 80) return { error: `${at}: give a hint of 3 to 80 characters` }
    const story = text(x.story)
    if (story.length < 20 || story.length > 600) return { error: `${at}: write 20 to 600 characters` }
    const lat = x.lat
    const lng = x.lng
    if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return { error: `${at}: put it on the map (latitude, longitude)` }
    const opens = text(x.opens) || null
    const closes = text(x.closes) || null
    if ((opens == null) !== (closes == null)) return { error: `${at}: give both opening times, or neither` }
    if (opens && closes && (!CLOCK.test(opens) || !CLOCK.test(closes) || opens >= closes)) return { error: `${at}: it must close after it opens, the same day` }
    let photo: Treasure['photo'] = null
    if (x.photo) {
      const p = x.photo as Record<string, unknown>
      const src = text(p.src)
      const alt = text(p.alt)
      const credit = text(p.credit)
      if (!httpsLink(src)) return { error: `${at}: use a full https:// link for the photo` }
      if (alt.length < 3 || alt.length > 200) return { error: `${at}: say what the photo shows (3 to 200 characters)` }
      if (credit.length > 120) return { error: `${at}: keep the credit under 120 characters` }
      photo = credit ? { src, alt, credit } : { src, alt }
    }
    const audio = text(x.audio) || null
    if (audio && !(httpsLink(audio) && /\.(mp3|m4a|ogg)$/i.test(new URL(audio).pathname))) return { error: `${at}: the recording must be an https:// link ending .mp3, .m4a or .ogg` }
    treasures.push({ id, kind: x.kind as TreasureKind, name, hint, story, lat, lng, byWater: x.byWater === true, opens, closes, photo, audio })
  }
  return { trail: { mode: t.mode, title, intro, treasures } }
}

/** A treasure further than this from the product's place is a slip in its numbers (6.24 for 6.42), not a long walk */
export const TRAIL_REACH_KM = 15

/** What still stops a trail being published, in plain words; empty when it can be */
export function trailBlockers (d: TrailDoc, place: { lat: number, lng: number } | null): string[] {
  const out: string[] = []
  if (d.title.length < 3) out.push('Give the trail a title')
  if (d.intro.length < 20) out.push('Write an introduction of at least 20 characters')
  if (!d.treasures.length) out.push('Add at least one treasure')
  if (!place) out.push('Set where the product happens (its latitude and longitude) first')
  else {
    for (const t of d.treasures) {
      const km = roughKm(place, t)
      if (km > TRAIL_REACH_KM) out.push(`${t.name} is ${Math.round(km)} km from the meeting place: check its numbers`)
    }
  }
  return out
}
const rad = (d: number) => d * Math.PI / 180
/** Straight-line kilometres, near enough for a slip check */
export const roughKm = (a: { lat: number, lng: number }, b: { lat: number, lng: number }) =>
  Math.hypot((b.lat - a.lat) * 110.6, (b.lng - a.lng) * 111.3 * Math.cos(rad((a.lat + b.lat) / 2)))

/** Two drafts say the same thing, whatever order their keys came back from the database in */
export function sameTrail (a: TrailDoc | null, b: TrailDoc | null): boolean {
  const flat = (v: unknown): unknown => Array.isArray(v) ? v.map(flat) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => x < y ? -1 : 1).map(([k, w]) => [k, flat(w)])) : v
  return JSON.stringify(flat(a)) === JSON.stringify(flat(b))
}

/** What a phone gets: the published trail, whose it is, and the numbers the view follows (System → Planner) */
export interface GuestTrail extends TrailDoc {
  slug: string
  product: string
  partner: string
  draft: boolean
  rules: TrailRulesForPhone
}
export interface TrailRulesForPhone { found: number, see: number, water: number, walkKmh: number, clipSeconds: number }
