/**
 * A gate (#1307, D484): its pin, the place everybody near it knows, which
 * side of the road it is on and what to look for; and every word a page or a
 * message says about it. Pure, shared by the server and the pages;
 * tests/unit/gates/gate.test.ts. The rule for all of it: nothing here says a
 * number of metres, a side or a day it hasn't been given.
 */
import { straightKm } from '../../../catalogue/shared/utils/nearYou'

export interface GatePoint { lat: number, lng: number }
/** Where the gate is from the landmark, for somebody coming from `from`. `lane`: one way in, so there is nothing to turn round */
export const GATE_PLACES = { before: 'Before it', across: 'Across from it', after: 'After it', lane: 'Only one way in' } as const
export type GatePlace = keyof typeof GATE_PLACES
export const GATE_SIDES = { left: 'On the left', right: 'On the right' } as const
export type GateSide = keyof typeof GATE_SIDES

/** What is said about a gate, whoever says it */
export interface GateWords {
  /** The place near it that everybody knows */
  landmark: string | null
  place: GatePlace | null
  side: GateSide | null
  /** The two ends of the road, from our own list of towns. `from` is the end `place` and `side` are told from */
  from: string | null
  to: string | null
  /** One line: what to look for, or do */
  look: string | null
}
export interface GateEnd extends GatePoint { name: string }
/** A gate as a page draws it */
export interface GateView extends GateWords {
  /** Whose gate: a business. Null for a guest's own, which names nobody */
  name: string | null
  pin: GatePoint
  /** Between the two pins; null without the landmark's, or when the pins aren't sure enough to say */
  metres: number | null
  /** Its two ends on the map, to open from the one nearer where the guest starts */
  ends: GateEnd[]
  /** `spot`: where in the photo the gate is, in hundredths across and down */
  photo: { small: string, large: string, spot: { x: number, y: number } | null } | null
  /** The day somebody stood there and pinned it; null for a pin that was typed or that the phone wasn't sure of */
  checkedOn: string | null
  /** The day it moved, while that is worth saying */
  movedOn: string | null
}

export const GATE_LIMITS = { landmark: 60, look: 80 } as const
/** How wide a gate's photo is kept: the page on a phone, a sharp phone, and the whole screen */
export const GATE_PHOTO_WIDTHS = [480, 750, 1600] as const

/** "Hoot twice.Blue gate" gets its space, so only a real address still has a word right after a dot */
const tidy = (v: unknown) => typeof v === 'string' ? v.normalize('NFC').replace(/([a-z]{2})\.(?=[A-Z])/g, '$1. ').replace(/\s+/g, ' ').trim() : ''
/** Links, addresses and phone numbers: the line goes into messages in our name, and a number is given only as D205 lets it be */
const NOT_WORDS = /[<>]|:\/\/|\bwww\.|@|[a-z0-9]\.[a-z]{2,}|(?:\d[\s().-]*){8,}/i
const has = <T extends string>(of: Record<T, unknown>, v: unknown): v is T => typeof v === 'string' && Object.hasOwn(of, v)

export const isGatePoint = (p: unknown): p is GatePoint => {
  const { lat, lng } = (p ?? {}) as Partial<GatePoint>
  return typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
}

/** The answers as they are kept, or the first to put right and where. `road`: the landmark and the gate's side of it are needed, as they are from whoever stands there */
export function checkGateWords(given: { [K in keyof GateWords]?: unknown }, o: { road: boolean }): { words: GateWords } | { problem: string, field: keyof GateWords } {
  const landmark = tidy(given.landmark) || null
  const look = tidy(given.look) || null
  const no = (field: keyof GateWords, problem: string) => ({ field, problem })
  if (!landmark && o.road) return no('landmark', 'Name a place near the gate that everybody knows.')
  if (landmark && landmark.length > GATE_LIMITS.landmark) return no('landmark', `Keep the place under ${GATE_LIMITS.landmark} characters.`)
  if (look && look.length > GATE_LIMITS.look) return no('look', `Keep it to one line, under ${GATE_LIMITS.look} characters.`)
  if (landmark && NOT_WORDS.test(landmark)) return no('landmark', 'Leave out links and phone numbers.')
  if (look && NOT_WORDS.test(look)) return no('look', 'Leave out links and phone numbers.')
  const place = landmark && has(GATE_PLACES, given.place) ? given.place : null
  if (!place && o.road) return no('place', 'Say if the gate is before it, across from it or after it.')
  if (!place || place === 'lane') return { words: { landmark, place, side: null, from: null, to: null, look } }
  const [from, to] = [tidy(given.from) || null, tidy(given.to) || null]
  if (!from) return no('from', 'Choose the town people come from.')
  if (from === to) return no('to', 'The two ends of the road are the same town.')
  if (!has(GATE_SIDES, given.side)) return no('side', 'Say if the gate is on the left or the right.')
  return { words: { landmark, place, side: given.side, from, to, look } }
}

/**
 * Metres between the landmark's pin and the gate's, as they are said: to 10,
 * or to 50 from 300 on. Null when the two could be anywhere near each other:
 * under 20 m, or what the phones weren't sure of is more than half of it; and
 * past 2 km, where the landmark isn't one.
 */
export function gateMetres(gate: GatePoint, landmark: GatePoint | null, unsure = 0): number | null {
  if (!landmark) return null
  const m = straightKm(gate, landmark) * 1000
  if (m < 20 || m > 2000 || unsure > m / 2) return null
  const step = m < 300 ? 10 : 50
  return Math.round(m / step) * step
}

/** The same gate for somebody coming the other way: the side, and before or after, turn round with the road */
export function turnGate<T extends Pick<GateWords, 'place' | 'side' | 'from' | 'to'>>(g: T): T {
  const place = g.place === 'before' ? 'after' : g.place === 'after' ? 'before' : g.place
  return { ...g, place, side: g.side && (g.side === 'left' ? 'right' : 'left'), from: g.to, to: g.from }
}
/** There is a road to draw, and another way to come along it */
export const hasRoad = (g: Pick<GateWords, 'place' | 'side'>) => !!g.side && !!g.place && g.place !== 'lane'
export const hasTwoWays = (g: Pick<GateWords, 'place' | 'side' | 'from' | 'to'>) => hasRoad(g) && !!g.from && !!g.to

/** "the Total station", "Auntie Mary's shop", "our church": as it goes inside a sentence */
export function theLandmark(landmark: string): string {
  if (/^(?:the|a|an|my|our)\s/i.test(landmark)) return landmark[0]!.toLowerCase() + landmark.slice(1)
  return /^\S+(?:\s\S+)?['’]s?\s/.test(landmark) ? landmark : `the ${landmark}`
}
const upper = (s: string) => s && s[0]!.toUpperCase() + s.slice(1)
const lower = (s: string) => s && s[0]!.toLowerCase() + s.slice(1)
/** "Gorge Walks' gate", "Dodi World's gate" */
export const theirGate = (name: string) => `${name}${/s$/i.test(name) ? '\'' : '\'s'} gate`

type Said = GateWords & { metres: number | null, name?: string | null }
/** Where the gate is, as the page's heading: "80 m after the Total station, on your left"; `end` says from which town too, for words read on their own */
export function gateWhere(g: Said, end = false): string {
  if (!g.landmark) return g.name ? theirGate(g.name) : 'The gate is at the pin'
  const it = theLandmark(g.landmark)
  if (!g.place) return `Next to ${it}`
  if (g.place === 'lane') return `Down the lane by ${it}`
  const side = `on your ${g.side}${end && g.from ? ` from ${g.from}` : ''}`
  if (g.place === 'across') return `Across from ${it}, ${side}`
  // Coming the other way they meet the gate first, so there is no landmark yet to count from
  if (g.place === 'before') return `${upper(side)}, ${g.metres ? '' : 'just '}before ${it}`
  return `${g.metres ? `${g.metres} m` : 'Just'} after ${it}, ${side}`
}
/** The one line with its full stop */
export const gateLook = (g: Pick<GateWords, 'look'>) => g.look ? /[.!?]$/.test(g.look) ? g.look : `${g.look}.` : ''
/** The line under the road, for somebody who has gone too far */
export function gateMissed(g: Said): string | null {
  if (!hasRoad(g)) return null
  if (g.place === 'before') return `Reached ${theLandmark(g.landmark!)}? You've passed the gate. Turn back${g.metres ? ` ${g.metres} m` : ''}.`
  return hasTwoWays(g) ? `Driven past it? Turn round, then tap From ${g.to}.` : 'Driven past it? Turn round.'
}
/** What the drawing shows, for somebody who can't see it */
export function gateRoadWords(g: Said): string {
  const it = theLandmark(g.landmark!)
  const come = g.from ? `You come from ${g.from}. ` : ''
  if (g.place === 'across') return `${come}The gate is on your ${g.side}, across from ${it}`
  return g.place === 'before' ? `${come}The gate is on your ${g.side}, before you reach ${it}` : `${come}Go ${g.metres ? `${g.metres} metres` : 'just'} past ${it} and the gate is on your ${g.side}`
}
/** Inside a message, after the time: "80 m after the Total station, on your left from Accra. Blue gate. Hoot twice." */
export function gateSentence(g: Said): string {
  const where = g.landmark ? lower(gateWhere(g, true)) : 'at the gate'
  return `${where}.${g.look ? ` ${gateLook(g)}` : ''}`
}
/** A meeting point in one line of words, where a page has room for no more: it follows "Meet at 09:45 at" */
export function gateMeetingPoint(g: Said & { name: string }): string {
  const words = `${theirGate(g.name)}${g.landmark ? `, ${lower(gateWhere(g, true))}` : ''}`
  return words.length > 200 ? `${words.slice(0, 199).trimEnd()}…` : words
}
/** For the roadside: read by somebody who is asked the way */
export const gateShowWords = (g: Said) => [g.name ? `${g.name}.` : null, g.landmark ? `${gateWhere(g).replace(/, on your (?:left|right)$/, '').replace(/^On your (?:left|right), (.)/, (_, c: string) => c.toUpperCase())}.` : null].filter(Boolean).join(' ')

/** "5 January 2027" */
export const gateDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
export const gateDayShort = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })

/**
 * Which way round the page opens for somebody who starts here: the other way
 * only when their start is that end, or plainly nearer it (half as far). With
 * no start known, or none of the ends on our map, it stays as it was told.
 */
export function opensTurned(g: Pick<GateView, 'place' | 'side' | 'from' | 'to' | 'ends'>, start: (GatePoint & { name?: string }) | null): boolean {
  if (!start || !hasTwoWays(g)) return false
  if (start.name === g.to) return true
  if (start.name === g.from) return false
  const at = (name: string | null) => g.ends.find(e => e.name === name)
  const [from, to] = [at(g.from), at(g.to)]
  return !!from && !!to && straightKm(start, to) < straightKm(start, from) / 2
}

/** "6.20361, 0.08912": as Google Maps copies a pin, and as it is pasted anywhere */
export const gatePinWords = (p: GatePoint) => `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`
/** A pin pasted from a maps app: two numbers, or a Google Maps address that holds them */
export function readGatePin(text: string): GatePoint | null {
  const m = /(-?\d{1,2}\.\d{2,})\s*,\s*(-?\d{1,3}\.\d{2,})/.exec(text.replace(/%2C/gi, ','))
  const p = m && { lat: Number(m[1]), lng: Number(m[2]) }
  return p && isGatePoint(p) ? p : null
}
