/**
 * Build your own (#111): an empty day with the mood set. `/plan?mood=<mood>`
 * opens the planner for the mood's first bookable occasion with `?own=<mood>`;
 * that occasion lends the day its look and its booking terms (the deposit,
 * D67), and nothing else: the day starts empty and the pass names the mood.
 * docs/code/27-planner.md, "Build your own".
 */
import { planPath } from '../../../themes/shared/utils/occasionAddress'
import type { StopKind } from './dayLayout'
import { moodOf, type Mood } from '../../../themes/shared/utils/occasions'

export const OWN_MOODS: Mood[] = ['escaping', 'celebrating', 'work', 'events']

/** What the pass calls an own day, by mood; any other value is just "your own day" */
const OWN_TITLE: Record<Mood, string> = { escaping: 'A getaway', celebrating: 'A celebration', work: 'A team day', events: 'A family gathering' }

export const isOwnMood = (x: unknown): x is Mood => typeof x === 'string' && (OWN_MOODS as string[]).includes(x)

/** `own` from the address: a mood, `day` for no mood, or null when it isn't an own day */
export function readOwn(x: unknown): Mood | 'day' | null {
  if (isOwnMood(x)) return x
  return x === 'day' || x === '1' ? 'day' : null
}

export const ownTitle = (own: Mood | 'day') => own === 'day' ? 'Your own day' : OWN_TITLE[own]

/**
 * The occasion an own day is planned under: the first bookable one in the
 * mood, in the order the home page shows them; with no mood, or none bookable
 * in it, the first bookable occasion of all. Null when nothing is bookable.
 */
export function ownAnchor(own: Mood | 'day', themes: Array<{ slug: string, status: string }>): string | null {
  const open = themes.filter(t => t.status === 'bookable')
  const inMood = own === 'day' ? undefined : open.find(t => moodOf(t.slug) === own)
  return (inMood ?? open[0])?.slug ?? null
}

/** The planner's address for an own day under its occasion */
export const ownLink = (anchor: string, own: Mood | 'day') => `${planPath(anchor)}?own=${own}`

/** Add by kind: the groups on an empty day, each with the kinds it holds */
export const ADD_KINDS: Array<{ key: string, label: string, kinds: StopKind[] }> = [
  { key: 'getting-there', label: 'Getting there', kinds: ['transfer'] },
  { key: 'things-to-do', label: 'Things to do', kinds: ['experience', 'day_pass'] },
  { key: 'food', label: 'Food', kinds: ['meal'] },
  { key: 'stays', label: 'Stays', kinds: ['stay_night'] },
  { key: 'extras', label: 'Extras', kinds: ['add_on'] }
]
