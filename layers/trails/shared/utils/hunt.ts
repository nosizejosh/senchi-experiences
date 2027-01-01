/**
 * Go hunts, slice 1 (#934, D383, D386): a hunt for one group's teams, made
 * from a finished trail. Each treasure has a card with a word on it; a team
 * types the word and the find is timed by the server. Pure, used by the
 * server and the pages; unit-tested in tests/unit/trails/hunt.test.ts.
 */
import type { HuntRules } from './huntRules'
import type { Treasure, TrailDoc } from './trail'

/** A treasure as a hunt keeps it: the trail's, as it was when the hunt was opened, with the word on its card */
export type HuntTreasure = Pick<Treasure, 'id' | 'kind' | 'name' | 'hint' | 'story' | 'photo' | 'audio' | 'lat' | 'lng'> & { word: string }
export interface Marshal { name: string, phone: string }
export type HuntState = 'soon' | 'on' | 'over' | 'off'

export const TEAMS_MIN = 2
/** One colour each on the map (huntColours in the page) */
export const TEAMS_MAX = 6
export const TREASURES_MIN = 3

/** What each person says yes to before their team can play. Change a line and change the version: it is kept with their yes */
export const HUNT_SAFETY_VERSION = 'hunt-2026-12-26'
export const HUNT_SAFETY = [
  'I\'ll stop before I look at my phone',
  'I\'ll stay on the paths and with my team',
  'If I\'m under 18, an adult is with me the whole time',
  'I have water and my phone is charged'
] as const
/** What whoever opens a hunt says yes to; kept with it */
export const HUNT_CHECKS = [
  { key: 'walked', label: 'Someone has walked it with a phone and found every card spot' },
  { key: 'hazards', label: 'Every well, drop and building site on it is covered, locked or closed off' },
  { key: 'cards', label: 'The cards will be up before the start and down after it' }
] as const

/* ----- Words on cards ----- */

/** Short, easy to read off a card and to type; none is another with a letter changed */
const WORDS = ['ADINKRA', 'BAOBAB', 'BASKET', 'BRIDGE', 'CALABASH', 'CANOE', 'CASSAVA', 'COCOA', 'COCONUT', 'COWRIE', 'DRUM', 'EAGLE', 'FEATHER', 'FISHER', 'FOREST', 'GINGER', 'GUAVA', 'HAMMOCK', 'HARBOUR', 'HIBISCUS', 'INDIGO', 'JOLLOF', 'KENTE', 'LAGOON', 'LANTERN', 'LEOPARD', 'LIZARD', 'MANGO', 'MARKET', 'MONSOON', 'ORANGE', 'PADDLE', 'PAPAYA', 'PEBBLE', 'PEPPER', 'PLANTAIN', 'RAINBOW', 'RIVER', 'SANDAL', 'SHEA', 'STOOL', 'SUNRISE', 'TAMARIND', 'THUNDER', 'TORTOISE', 'TRUMPET', 'VILLAGE', 'WHISTLE', 'YAM', 'ZEBRA']

/** `rand(n)` gives a whole number from 0 up to n, from a source nobody can guess (crypto on the server) */
export function newWords(count: number, rand: (n: number) => number): string[] {
  const left = [...WORDS]
  // No 0 or 1 in the number: on a card they read as O and I
  return Array.from({ length: count }, () => `${left.splice(rand(left.length), 1)[0]} ${2 + rand(8)}${2 + rand(8)}`)
}
/** "kente-47 " is KENTE 47 */
export const plainWord = (typed: unknown) => typeof typed === 'string' ? typed.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 24) : ''

/* ----- The day ----- */

const perDegree = Math.PI / 180
/** Sunrise and sunset in minutes after midnight, Ghana time, to about two minutes; plenty near the equator */
export function daylight(date: string, place: { lat: number, lng: number }): { sunrise: number, sunset: number } {
  const start = Date.UTC(Number(date.slice(0, 4)), 0, 0)
  const n = Math.round((Date.parse(`${date}T00:00:00Z`) - start) / 86_400_000)
  const b = 360 * (n - 81) / 364 * perDegree
  const equation = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b)
  const tilt = 23.44 * Math.sin(360 * (284 + n) / 365 * perDegree) * perDegree
  const lat = place.lat * perDegree
  const half = Math.acos((Math.sin(-0.833 * perDegree) - Math.sin(lat) * Math.sin(tilt)) / (Math.cos(lat) * Math.cos(tilt))) / perDegree * 4
  const noon = 720 - 4 * place.lng - equation
  return { sunrise: Math.round(noon - half), sunset: Math.round(noon + half) }
}
export const clockWords24 = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
const minutesOf = (hhmm: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(hhmm) ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) : null

export interface HuntPlan {
  trail: TrailDoc
  /** Ids of the trail's treasures this hunt uses */
  uses: string[]
  date: string
  from: string
  to: string
  teams: number
  /** The plan's size, or how many have joined it when that is more */
  people: number
  /** Names of the marshals who have a number too */
  marshals: string[]
  /** `none`: nobody crosses a road or a drive between treasures; else the marshal who stands at the crossing */
  crossing: { none: true } | { marshal: string } | null
  checks: string[]
  now: Date
}
/** What still stops a hunt being opened, in plain words; empty when it can be */
export function huntBlockers(h: HuntPlan, rules: HuntRules): string[] {
  const out: string[] = []
  const used = h.trail.treasures.filter(t => h.uses.includes(t.id))
  if (h.trail.mode !== 'walk') out.push('A hunt is on foot: this trail is a boat trip')
  if (used.length < TREASURES_MIN) out.push(`Use at least ${TREASURES_MIN} treasures`)
  for (const t of used.filter(t => t.byWater)) out.push(`${t.name} is by the water: leave it out`)
  const from = minutesOf(h.from)
  const to = minutesOf(h.to)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(h.date) || Number.isNaN(Date.parse(`${h.date}T00:00:00Z`)) || from == null || to == null) out.push('Give the day, the start and the end')
  else if (to <= from) out.push('It must end after it starts')
  else {
    if (to - from > rules.longestHours * 60) out.push(`Keep it to ${rules.longestHours} ${rules.longestHours === 1 ? 'hour' : 'hours'}`)
    if (Date.parse(`${h.date}T${h.from}:00Z`) <= h.now.getTime()) out.push('The start has passed')
    if (used.length) {
      const sun = daylight(h.date, used[0]!)
      const last = sun.sunset - rules.daylightMinutes
      if (to > last) out.push(`End by ${clockWords24(last)}: the sun sets about ${clockWords24(sun.sunset)}`)
      if (from < sun.sunrise) out.push(`Start after ${clockWords24(sun.sunrise)}, when the sun is up`)
      for (const t of used.filter(t => t.opens && t.closes && (minutesOf(t.opens)! > from || minutesOf(t.closes)! < to))) out.push(`${t.name} is open only ${t.opens} to ${t.closes}: leave it out or move the hunt`)
    }
  }
  if (!Number.isInteger(h.teams) || h.teams < TEAMS_MIN || h.teams > TEAMS_MAX) out.push(`Have ${TEAMS_MIN} to ${TEAMS_MAX} teams`)
  else if (h.teams * rules.teamPeople < h.people) out.push(`${h.people} people need at least ${Math.ceil(h.people / rules.teamPeople)} teams of ${rules.teamPeople}`)
  // Whoever stands at a crossing stays there, so they don't count for the people
  const atRoad = h.crossing && 'marshal' in h.crossing ? 1 : 0
  const need = Math.max(1, Math.ceil(h.people / rules.peoplePerMarshal)) + atRoad
  if (h.marshals.length < need) out.push(!h.people ? 'Name a marshal' : `${h.people} people need ${need} ${need === 1 ? 'marshal' : 'marshals'}${atRoad ? ', counting the one at the crossing' : ''}`)
  if (!h.crossing || ('marshal' in h.crossing && !h.marshals.includes(h.crossing.marshal.trim()))) out.push('Say whether anyone crosses a road or a drive, and which marshal stands there')
  for (const c of HUNT_CHECKS) if (!h.checks.includes(c.key)) out.push(`Confirm: ${c.label.charAt(0).toLowerCase()}${c.label.slice(1)}`)
  return out
}

/* ----- Playing ----- */

export function huntState(h: { startsAt: Date | string, endsAt: Date | string, stopped: boolean }, now: number): HuntState {
  if (h.stopped) return 'off'
  if (now < new Date(h.startsAt).getTime()) return 'soon'
  return now < new Date(h.endsAt).getTime() ? 'on' : 'over'
}
/** When a team's next find counts; null when it counts now */
export function nextFindAt(finds: Array<{ at: Date | string }>, waitMinutes: number, now: number): Date | null {
  if (!finds.length) return null
  const next = Math.max(...finds.map(f => new Date(f.at).getTime())) + waitMinutes * 60_000
  return next > now ? new Date(next) : null
}

/** A team's name as they write it: no links, numbers to call or line breaks */
export function cleanTeamName(raw: unknown): string | null {
  const s = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : ''
  if (s.length < 2 || s.length > 24 || !/^[\p{L}\p{N}][\p{L}\p{N}\p{M} '’&!-]*$/u.test(s) || /\d{5}/.test(s.replace(/\D+/g, m => m.length > 1 ? ' ' : ''))) return null
  return s
}

/**
 * The order of the teams, whichever view is open (Josh, 26 December): most
 * finds first; level teams by who got to that number first. Teams with none
 * share the last place, in the order they were made.
 */
export function standings<T extends { idx: number, finds: Array<{ at: Date | string }> }>(teams: T[]): Array<T & { place: number }> {
  const last = (t: T) => t.finds.length ? Math.max(...t.finds.map(f => new Date(f.at).getTime())) : Infinity
  const same = (a: T, b: T) => a.finds.length === b.finds.length && last(a) === last(b)
  const order = [...teams].sort((a, b) => b.finds.length - a.finds.length || (same(a, b) ? 0 : last(a) - last(b)) || a.idx - b.idx)
  const out: Array<T & { place: number }> = []
  for (const [i, t] of order.entries()) out.push({ ...t, place: i && same(order[i - 1]!, t) ? out[i - 1]!.place : i + 1 })
  return out
}

/**
 * Where each treasure goes on the drawing, 0 to 100 each way, north at the
 * top. Players get these and never a coordinate (D386): in a host's grounds
 * those are the front door. Spots too close to tell apart are eased apart.
 */
export function drawnAt(treasures: Array<{ id: string, lat: number, lng: number }>): { spots: Array<{ id: string, x: number, y: number }>, across: number } {
  if (!treasures.length) return { spots: [], across: 0 }
  const lat0 = treasures.reduce((s, t) => s + t.lat, 0) / treasures.length
  const m = treasures.map(t => ({ id: t.id, x: t.lng * 111_320 * Math.cos(lat0 * perDegree), y: -t.lat * 110_574 }))
  const mid = (k: 'x' | 'y') => (Math.min(...m.map(p => p[k])) + Math.max(...m.map(p => p[k]))) / 2
  const [cx, cy] = [mid('x'), mid('y')]
  const span = Math.max(20, ...(['x', 'y'] as const).map(k => Math.max(...m.map(p => p[k])) - Math.min(...m.map(p => p[k]))))
  const EDGE = 12
  const GAP = 15
  const spots = m.map(p => ({ id: p.id, x: 50 + (p.x - cx) / span * (100 - 2 * EDGE), y: 50 + (p.y - cy) / span * (100 - 2 * EDGE) }))
  const keep = (v: number) => Math.min(100 - EDGE, Math.max(EDGE, v))
  for (let round = 0; round < 60; round++) {
    for (let i = 0; i < spots.length; i++) {
      for (let j = i + 1; j < spots.length; j++) {
        const [a, b] = [spots[i]!, spots[j]!]
        const d = Math.hypot(b.x - a.x, b.y - a.y)
        if (d >= GAP) continue
        // Two in the very same spot part sideways, each pair in its own direction
        const [ux, uy] = d > 0.01 ? [(b.x - a.x) / d, (b.y - a.y) / d] : [Math.cos(i + j * 2), Math.sin(i + j * 2)]
        const push = (GAP - d) / 2
        Object.assign(a, { x: keep(a.x - ux * push), y: keep(a.y - uy * push) })
        Object.assign(b, { x: keep(b.x + ux * push), y: keep(b.y + uy * push) })
      }
    }
  }
  return { spots: spots.map(s => ({ id: s.id, x: Math.round(s.x), y: Math.round(s.y) })), across: Math.max(10, Math.round(span / 10) * 10) }
}

/* ----- What the page says ----- */

const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve']
const count = (n: number) => COUNT[n] ?? String(n)
export const huntCount = count
type Placed = { id: string, name: string, place: number, finds: Array<{ at: Date | string }> }

/** How my team stands, in a line; for someone in no team, who is ahead */
export function standingWords(order: Placed[], mine: string | null): string {
  const first = order[0]
  if (!first?.finds.length) return 'Nobody has found one yet'
  const me = order.find(t => t.id === mine)
  if (!me) return `${first.name} are ahead`
  if (me.id === first.id) {
    const lead = me.finds.length - (order[1]?.finds.length ?? 0)
    return lead ? `You're ahead by ${count(lead).toLowerCase()}` : 'You\'re ahead: you got there first'
  }
  const gap = first.finds.length - me.finds.length
  return gap ? `${count(gap)} behind ${first.name}` : `Level with ${first.name}, who got there first`
}
/** The end, in a line */
export function resultWords(order: Placed[], mine: string | null): string {
  const won = order.filter(t => t.place === 1)
  if (!won[0]?.finds.length) return 'Nobody found one this time'
  if (won.length > 1) return `${won.map(t => t.name).join(' and ')} share it`
  return won[0].id === mine ? 'You win it' : `${won[0].name} win it`
}
/** Above the map */
export function flagWords(open: number, total: number): string {
  if (!open) return 'Every treasure has a flag'
  if (open === total) return 'No flags yet'
  return `${count(open)} ${open === 1 ? 'treasure has' : 'treasures have'} no flag yet`
}
/** "12:40", "1 h 05", "2 days" */
export function huntCountdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  if (s >= 2 * 86_400) return `${Math.floor(s / 86_400)} days`
  const h = Math.floor(s / 3600)
  const m = Math.floor(s / 60) % 60
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}
