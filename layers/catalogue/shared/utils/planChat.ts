/**
 * The chat start (#111): before the sky, I ask one thing at a time, with
 * answers as tiles and the guest's own words in the talk box. Every answer
 * lands on the pass at once. Pure and unit-tested; the planner page applies
 * the answers and the quote engine prices them (D39). docs/code/27-planner.md
 */
import type { Mood } from '../../../themes/shared/utils/occasions'
import type { StopKind } from './dayLayout'
import { nextWeekday } from './stayDates'
import { startDayOf, WEEKDAYS } from '../../../themes/shared/utils/startDay'

export type ChatStep = 'what' | 'when' | 'who' | 'feel'

/** The questions in order: "what for" only on an own day, "how many" only when there's a choice */
export function chatSteps(o: { own: boolean, min: number, max: number }): ChatStep[] {
  return [...(o.own ? ['what' as const] : []), 'when', ...(o.max > o.min ? ['who' as const] : []), 'feel']
}

const WHAT_ASK: Record<Mood | 'day', string> = {
  celebrating: 'Lovely. What are we celebrating?',
  escaping: 'Lovely. What\'s the getaway for?',
  work: 'Great. What\'s the team day for?',
  events: 'I\'m here to help. What brings everyone together?',
  day: 'Lovely. What\'s the day for?'
}

/** What I ask at each step; `added` is what the last answer put in the day */
export function chatQuestion(step: ChatStep, o: { own: Mood | 'day' | null, occasion: string, first: boolean, added?: boolean, empty?: boolean }): string {
  if (step === 'what') return WHAT_ASK[o.own ?? 'day']
  if (step === 'when') return o.first ? `Let's plan your ${o.occasion}. Which day?` : 'Which day?'
  if (step === 'who') return 'How many of you?'
  if (o.added) return 'Anything else?'
  return o.empty ? 'What should the day have?' : 'Anything to add?'
}

export interface Tile { label: string, sub?: string }
export interface WhatTile extends Tile { name: string | null }

const WHAT: Record<Mood | 'day', WhatTile[]> = {
  celebrating: [
    { label: 'A birthday', sub: 'Cake and good company', name: 'A birthday' },
    { label: 'An anniversary', sub: 'The two of you', name: 'An anniversary' },
    { label: 'A graduation', sub: 'The whole family', name: 'A graduation' }
  ],
  escaping: [
    { label: 'Time for two', sub: 'Slow and quiet', name: 'Time for two' },
    { label: 'Friends by the water', sub: 'A lively day out', name: 'Friends by the water' },
    { label: 'Rest and reset', sub: 'Switch off', name: 'Rest and reset' }
  ],
  work: [
    { label: 'A team day out', sub: 'Get everyone together', name: 'A team day out' },
    { label: 'An offsite', sub: 'Work, then the water', name: 'An offsite' },
    { label: 'Clients', sub: 'Host them well', name: 'A day for clients' }
  ],
  events: [
    { label: 'Family time', sub: 'Everyone in one place', name: 'Family time' },
    { label: 'Coming home', sub: 'Visiting from abroad', name: 'Coming home' },
    { label: 'Remembering someone', sub: 'Quiet and simple', name: 'Remembering someone' }
  ],
  day: [
    { label: 'Celebrating', sub: 'A birthday, a win', name: 'A celebration' },
    { label: 'Getting away', sub: 'Slow down somewhere quiet', name: 'A getaway' },
    { label: 'With the team', sub: 'Colleagues or clients', name: 'A team day' }
  ]
}

/** "What for?" answers by mood; the last one leaves it to the guest's own words */
export const whatTiles = (own: Mood | 'day'): WhatTile[] => [...WHAT[own], { label: 'Something else', sub: 'Tell me below', name: null }]

/** A name for the day from the guest's own words: trimmed, at most 40 characters, a capital first */
export function dayName(text: string): string | null {
  const t = text.trim().replace(/\s+/g, ' ').replace(/[.!?]+$/, '')
  if (t.length < 2) return null
  const cut = t.length > 40 ? `${t.slice(0, 39).replace(/\s+\S*$/, '')}…` : t
  return cut.charAt(0).toUpperCase() + cut.slice(1)
}

export interface WhenTile extends Tile { date: string | null }

const DAY_MS = 86_400_000
const isoAfter = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)

/** "Which day?": the occasion's own first day (System → Themes, #679) after today, the one after, or the calendar */
export function whenTiles(today: string, startDay?: number | null, earliestDays = 0): WhenTile[] {
  const day = startDayOf(startDay)
  // The first day that can be booked is a setting (#858): today by default on the live site; callers pass it
  const first = nextWeekday(isoAfter(today, earliestDays), day)
  return [
    { label: `This ${WEEKDAYS[day]}`, date: first },
    { label: `Next ${WEEKDAYS[day]}`, date: isoAfter(first, 7) },
    { label: 'Pick a date', sub: 'Open the calendar', date: null }
  ]
}

export interface GroupTile extends Tile { from: number, to: number }

const BANDS: Array<[number, number]> = [[1, 1], [2, 2], [3, 5], [6, 10], [11, 20], [21, 40], [41, 200]]

/**
 * "How many?": up to four tiles within the occasion's group size. A single
 * number is the answer; a range asks "exactly how many?" next. Anything past
 * the fourth tile is one "more" tile up to the most.
 */
export function groupTiles(min: number, max: number): GroupTile[] {
  const bands = BANDS.map(([a, b]) => [Math.max(a, min), Math.min(b, max)] as [number, number]).filter(([a, b]) => a <= b)
  const kept = bands.length > 4 ? [...bands.slice(0, 3), [bands[3]![0], bands.at(-1)![1]] as [number, number]] : bands
  return kept.map(([a, b]) => ({
    from: a,
    to: b,
    label: a === b ? (a === 1 ? 'Just me' : a === 2 ? 'Two of us' : `${a} of us`) : `${a} to ${b}`,
    ...(a === 1 && b === 1 ? { sub: 'A day to myself' } : a === 2 && b === 2 ? { sub: 'You and one more' } : {})
  }))
}

export interface FeelTile extends Tile { product?: string, surprise?: boolean, done?: boolean }

/** How each kind is offered in the chat; stays come from the night offer, not here */
const FEEL_KIND: Array<{ kinds: StopKind[], label: string }> = [
  { kinds: ['experience', 'day_pass'], label: 'Something to do' },
  { kinds: ['meal'], label: 'Food' },
  { kinds: ['add_on'], label: 'A special touch' },
  { kinds: ['transfer'], label: 'A driver from Accra' }
]

/**
 * "What should the day have?": one published thing per kind not yet in the
 * day (the occasion's own first), "Surprise me" on an empty own day (the
 * occasion's own stops), and "That's it" to see the day.
 */
export function feelTiles(o: {
  options: Array<{ slug: string, name: string, kind: StopKind | null }>
  inPlan: Set<string>
  prefer?: string[]
  surprise?: boolean
}): FeelTile[] {
  const prefer = o.prefer ?? []
  const rank = (slug: string) => { const i = prefer.indexOf(slug); return i < 0 ? prefer.length : i }
  const tiles: FeelTile[] = []
  const hasTransfer = o.options.some(x => x.kind === 'transfer' && o.inPlan.has(x.slug))
  for (const k of FEEL_KIND) {
    if (k.kinds.includes('transfer') && hasTransfer) continue
    const pick = o.options
      .map((x, i) => ({ x, i }))
      .filter(({ x }) => !!x.kind && k.kinds.includes(x.kind) && !o.inPlan.has(x.slug))
      .sort((a, b) => rank(a.x.slug) - rank(b.x.slug) || a.i - b.i)[0]?.x
    if (pick) tiles.push({ label: k.label, sub: pick.name, product: pick.slug })
  }
  if (o.surprise) tiles.unshift({ label: 'Surprise me', sub: 'My plan for this', surprise: true })
  return [...tiles.slice(0, 4), { label: 'That\'s it', sub: 'Show me my day', done: true }]
}
