/**
 * Where a treasure sits on the screen (#128, D306): plain geometry from the
 * phone's place, the way its camera points, and each treasure's place. Works
 * the same on Android and iPhone, with no AR library: that places a marker
 * well enough for "look this way", not to pin it to a rock. Pure and small;
 * unit-tested in tests/unit/trails/trail-view.test.ts.
 */
import type { Treasure, TrailMode, TrailRulesForPhone } from '../../shared/utils/trail'

export interface Place { lat: number, lng: number }
/** `accuracy` in metres; `speed` in metres a second, null when the phone doesn't say */
export interface Fix extends Place { accuracy: number, speed: number | null, at: number }
/** Where the camera points: compass degrees from north, and degrees above (+) or below (−) level */
export interface Aim { heading: number, pitch: number }

const D = Math.PI / 180
const EARTH = 6_371_000
/** 0 to 360 */
export const turn = (deg: number) => ((deg % 360) + 360) % 360
/** −180 to 180: how far to turn from one heading to another, right is positive */
export const off = (from: number, to: number) => turn(to - from + 180) - 180

export function metresBetween (a: Place, b: Place): number {
  const h = Math.sin((b.lat - a.lat) * D / 2) ** 2 + Math.cos(a.lat * D) * Math.cos(b.lat * D) * Math.sin((b.lng - a.lng) * D / 2) ** 2
  return 2 * EARTH * Math.asin(Math.sqrt(h))
}
export function bearingTo (a: Place, b: Place): number {
  const l = (b.lng - a.lng) * D
  return turn(Math.atan2(Math.sin(l) * Math.cos(b.lat * D), Math.cos(a.lat * D) * Math.sin(b.lat * D) - Math.sin(a.lat * D) * Math.cos(b.lat * D) * Math.cos(l)) / D)
}
/** The place this far away on this bearing: practice lays a trail out around the guest with it */
export function placeAt (from: Place, bearing: number, metres: number): Place {
  const d = metres / EARTH
  const lat = Math.asin(Math.sin(from.lat * D) * Math.cos(d) + Math.cos(from.lat * D) * Math.sin(d) * Math.cos(bearing * D))
  const lng = from.lng * D + Math.atan2(Math.sin(bearing * D) * Math.sin(d) * Math.cos(from.lat * D), Math.cos(d) - Math.sin(from.lat * D) * Math.sin(lat))
  return { lat: lat / D, lng: lng / D }
}

/**
 * The way the back camera points, from the browser's orientation angles
 * (W3C Device Orientation: Z by alpha, X by beta, Y by gamma). The camera
 * looks along the phone's −z, so its direction doesn't depend on how the
 * screen is turned.
 */
export function aimFrom (alpha: number, beta: number, gamma: number): Aim {
  const [a, b, g] = [alpha * D, beta * D, gamma * D]
  const east = -(Math.cos(a) * Math.sin(g) + Math.sin(a) * Math.sin(b) * Math.cos(g))
  const north = -(Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.sin(b) * Math.cos(g))
  const up = -(Math.cos(b) * Math.cos(g))
  return { heading: turn(Math.atan2(east, north) / D), pitch: Math.asin(Math.max(-1, Math.min(1, up))) / D }
}

/**
 * An iPhone's angles start from wherever the phone was, beside a compass
 * reading of its top edge. The top edge points at −alpha in the phone's own
 * frame however far it leans sideways, so that is what the reading is matched
 * with: matching the camera's heading was up to 28° out on a leaning phone.
 * Null once the phone is nearly upright: there the top edge points at the sky.
 */
export const compassMatch = (alpha: number, beta: number, compass: number): number | null =>
  Math.cos(beta * D) > 0.17 ? off(turn(-alpha), compass) : null

/** Eases a jumpy compass towards its new reading, the short way round */
export const ease = (was: number | null, now: number, part = 0.25) => was == null ? turn(now) : turn(was + off(was, now) * part)

/** "Turn right", for the ring and for people who can't see the pins */
export function wayWords (delta: number): string {
  const d = Math.abs(delta)
  if (d <= 20) return 'Straight ahead'
  if (d >= 150) return 'Behind you'
  return `Turn ${delta > 0 ? 'right' : 'left'}`
}
const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
/** With no compass (a laptop): "north-east" */
export const pointWords = (bearing: number) => POINTS[Math.round(turn(bearing) / 45) % 8]!
/** 7 → "7 m", 143 → "140 m", 2140 → "2.1 km" */
export function farWords (m: number): string {
  if (m < 10) return `${Math.max(1, Math.round(m))} m`
  if (m < 1000) return `${Math.round(m / 10) * 10} m`.replace(/^1000 m$/, '1 km')
  return m < 10_000 ? `${(m / 1000).toFixed(1).replace(/\.0$/, '')} km` : `${Math.round(m / 1000)} km`
}

/** Ghana is GMT all year, so UTC's clock is Ghana's */
export const isOpen = (t: Pick<Treasure, 'opens' | 'closes'>, at: Date) => {
  if (!t.opens || !t.closes) return true
  const now = at.toISOString().slice(11, 16)
  return now >= t.opens && now < t.closes
}

/**
 * Walking, from the last places the phone gave: its own speed where it says
 * one, else how far it moved over the longest stretch it has of 2 to 10
 * seconds, taking off what the places could be wrong by (a phone standing
 * still under trees wanders).
 */
export function isWalking (fixes: Fix[], walkKmh: number): boolean {
  const last = fixes.at(-1)
  if (!last) return false
  const limit = walkKmh / 3.6
  if (last.speed != null && Number.isFinite(last.speed)) return last.speed > limit
  const before = fixes.find(f => last.at - f.at >= 2000 && last.at - f.at <= 10_000)
  if (!before) return false
  const moved = metresBetween(before, last) - Math.max(before.accuracy, last.accuracy) / 2
  return moved / ((last.at - before.at) / 1000) > limit
}

export interface Seen {
  id: string
  metres: number
  bearing: number
  /** How far to turn, right positive; null with no compass */
  delta: number | null
  found: boolean
  open: boolean
  /** Near enough to open, and open now */
  here: boolean
  byWater: boolean
}
/** `place`: I don't know where you are well enough to keep the camera on safely */
export type Cover = 'walking' | 'water' | 'place' | null
/** A place older than this, or vaguer, can't keep anyone away from water. The phone is asked again every 5 seconds */
export const STALE_MS = 20_000
export const VAGUE_METRES = 60
export interface TrailNow {
  /** Everything within sight, nearest first */
  seen: Seen[]
  /** The nearest that isn't found yet, however far */
  next: Seen | null
  /** What can be opened here: not found first, then the nearest */
  here: Seen | null
  /** Why the camera must be off right now. Water wins: it matters more */
  cover: Cover
  /** Metres to the nearest treasure, when nothing is in sight */
  awayMetres: number | null
}

/**
 * Everything the view needs from one place and heading. On a walk the camera
 * may be on only while the phone knows where it is: with no place, an old one
 * or a vague one, `cover` is `place`, so the water rule never fails open.
 */
export function trailNow (o: { mode: TrailMode, treasures: Treasure[], rules: TrailRulesForPhone, fixes: Fix[], heading: number | null, found: ReadonlySet<string>, at: Date, practice?: boolean }): TrailNow {
  const me = o.fixes.at(-1)
  const guarded = !o.practice && o.mode === 'walk'
  if (!me) return { seen: [], next: null, here: null, cover: guarded ? 'place' : null, awayMetres: null }
  const all: Seen[] = o.treasures.map((t) => {
    const metres = metresBetween(me, t)
    const bearing = bearingTo(me, t)
    const open = isOpen(t, o.at)
    return { id: t.id, metres, bearing, delta: o.heading == null ? null : off(o.heading, bearing), found: o.found.has(t.id), open, here: open && metres <= o.rules.found, byWater: t.byWater }
  }).sort((a, b) => a.metres - b.metres)
  // The phone's place could be out by its accuracy, so the guard reaches that much further
  const cover: Cover = !guarded
    ? null
    : all.some(s => s.byWater && s.metres <= o.rules.water + me.accuracy)
      ? 'water'
      : o.at.getTime() - me.at > STALE_MS || me.accuracy > VAGUE_METRES ? 'place' : isWalking(o.fixes, o.rules.walkKmh) ? 'walking' : null
  const here = all.filter(s => s.here)
  const seen = all.filter(s => s.metres <= o.rules.see)
  return {
    seen,
    next: all.find(s => !s.found) ?? null,
    here: here.find(s => !s.found) ?? here[0] ?? null,
    cover,
    awayMetres: seen.length || !all.length ? null : all[0]!.metres
  }
}

/** A phone's main camera sees about this much along the long side of its video, in degrees */
export const LONG_SIDE = 65
/**
 * How much of that the screen shows across: the picture fills the screen, so
 * a tall phone crops its sides. Taking the camera's whole view instead made
 * pins drift against the scene as the phone turned.
 */
export function acrossOf (video: { width: number, height: number }, shape: { width: number, height: number }): number {
  const [vw, vh] = [video.width || shape.width, video.height || shape.height]
  const reach = Math.max(vw, vh) / 2 / Math.tan(LONG_SIDE / 2 * D)
  const k = Math.max(shape.width / vw, shape.height / vh)
  return 2 * Math.atan(shape.width / k / 2 / reach) / D
}

export interface Pin { id: string, x: number, y: number, size: number }
/**
 * Pins inside the picture, as parts of its width and height (0 to 1), far
 * ones first so near ones draw on top. Pins sit on the level line, a little
 * lower as they get near, so the nearest reads as standing on the path.
 */
export function pinsOn (seen: Seen[], aim: Aim, shape: { width: number, height: number }, see: number, wide: number): Pin[] {
  const across = Math.tan(wide / 2 * D)
  const down = across * shape.height / Math.max(1, shape.width)
  const out: Pin[] = []
  for (const s of seen) {
    if (s.byWater) continue
    const d = off(aim.heading, s.bearing)
    if (Math.abs(d) >= 80) continue
    const x = 0.5 + Math.tan(d * D) / (2 * across)
    if (x < 0.04 || x > 0.96) continue
    const near = 1 - Math.min(1, s.metres / see)
    // The camera's own tilt moves the level line; held flat it would run off to infinity, so stop short of that
    const up = Math.max(-80, Math.min(80, -near * 4 - aim.pitch))
    const y = 0.5 - Math.tan(up * D) / (2 * down)
    out.push({ id: s.id, x, y: Math.max(0.12, Math.min(0.72, y)), size: 0.62 + near * 0.6 })
  }
  return out.reverse()
}
/** How many in sight are outside the picture, by side */
export function offScreen (seen: Seen[], pins: Pin[]): { left: number, right: number } {
  const shown = new Set(pins.map(p => p.id))
  const rest = seen.filter(s => !shown.has(s.id) && !s.byWater && !s.found && s.delta != null)
  return { left: rest.filter(s => s.delta! < 0).length, right: rest.filter(s => s.delta! >= 0).length }
}

/** Practice: the same treasures laid out around where you stand, so anyone can try it at home. The first is straight ahead and nearest */
export function laidAround (treasures: Treasure[], me: Place, heading: number): Treasure[] {
  const n = Math.max(1, treasures.length)
  return treasures.map((t, i) => ({ ...t, byWater: false, opens: null, closes: null, ...placeAt(me, turn(heading + i * 360 / n), i ? 35 + (i % 3) * 25 : 26) }))
}
