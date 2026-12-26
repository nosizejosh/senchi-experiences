/**
 * "Keep it on your phone" (#980, D389): the card that offers the app on a
 * booking and on a saved plan, and the note on the phone that says what the
 * app opens on. Pure; the card is KeepOnPhone.vue, the page that reads the
 * note is public/open.js (tests/unit/themes/keep-on-phone.test.ts runs it).
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export type KeepRules = { offer: string, againDays: number }
export const KEEP_DEFAULTS: KeepRules = { offer: 'both', againDays: 0 }

export const KEEP_RULES: RuleGroup<KeepRules> = {
  key: 'keep_on_phone',
  title: 'The app on the home screen',
  intro: 'The card that offers guests the app on their phone. Get the app, at the bottom of every page, is always there.',
  fields: [
    { key: 'offer', kind: 'choice', label: 'Show the card', options: [{ value: 'both', label: 'Once booked, and on a plan they come back to' }, { value: 'booked', label: 'Once booked only' }, { value: 'no', label: 'Never' }] },
    { key: 'againDays', kind: 'number', label: 'After Not now, offer it again after', help: '0: not again. Not now on a plan and on a booking count apart.', unit: 'days', min: 0, max: 365 }
  ],
  defaults: KEEP_DEFAULTS,
  appliesTo: 'Guests see it the next time they open a page.'
}

export type KeepKind = 'plan' | 'trip'
/**
 * What this phone answered, in a cookie so the server draws the page right the
 * first time (as useGuestPrefs): the day Not now was tapped, by kind, and
 * whether the app is on the phone. Nothing is set before one of those
 */
export const KEEP_COOKIE = 'senchi_keep'
export type KeepAnswers = Partial<Record<KeepKind, string>> & { app?: true }

const ISO = /^\d{4}-\d{2}-\d{2}$/

/** The cookie as it may have come back: only what belongs in it */
export function keepAnswers(v: unknown): KeepAnswers {
  const o = v && typeof v === 'object' ? v as Record<string, unknown> : {}
  const out: KeepAnswers = {}
  for (const k of ['plan', 'trip'] as const) if (typeof o[k] === 'string' && ISO.test(o[k])) out[k] = o[k]
  if (o.app === true) out.app = true
  return out
}

/** Whether the card may be offered: the setting has it on, the app isn't there already, and Not now wasn't tapped or was long enough ago */
export function mayOffer(kind: KeepKind, rules: KeepRules, answers: KeepAnswers, today: string): boolean {
  if (answers.app || rules.offer === 'no' || (rules.offer === 'booked' && kind === 'plan')) return false
  const on = answers[kind]
  if (!on) return true
  return rules.againDays > 0 && Date.parse(today) - Date.parse(on) >= rules.againDays * 86_400_000
}

/** A phone whose browser menu can add to the home screen, from its user agent: not a laptop, and not the browser inside an app such as Instagram, which can't */
export const canKeep = (ua: string): boolean => (/Android/.test(ua) && !/; wv\)/.test(ua)) || (/iPhone|iPod/.test(ua) && /Safari\//.test(ua))

/** What the app opens on: a page of ours, until a day */
export interface Pocket { to: string, until: string }
export const POCKET_KEY = 'senchi:pocket'
/** Only a plan or a booking's own link: with anything else in the note, the app opens on the home page. public/open.js has the same pattern */
export const POCKET_TO = /^\/(?:plan\/[a-z0-9-]{1,60}(?:\?own=[a-z]{1,20})?|booking\/[A-Z0-9-]{4,20}\?token=[\w.%-]{1,200})$/

export function readPocket(text: string | null, today: string): Pocket | null {
  try {
    const v = JSON.parse(text ?? 'null') as Pocket | null
    return v && typeof v.to === 'string' && POCKET_TO.test(v.to) && typeof v.until === 'string' && ISO.test(v.until) && v.until >= today ? { to: v.to, until: v.until } : null
  }
  catch {
    return null
  }
}

/** Two addresses of one booking: its link is signed again when it moves, so only the code counts */
const samePage = (a: string, b: string) => a.split('?')[0] === b.split('?')[0]

/**
 * What the app opens on once this booking's page is open: the booking while it
 * is booked and not over, unless a sooner one is already there. A trip called
 * off, or over, is taken away. Null: nothing kept
 */
export function pocketAfter(kept: Pocket | null, trip: Pocket, booked: boolean, today: string): Pocket | null {
  if (!booked || trip.until < today) return kept && samePage(kept.to, trip.to) ? null : kept
  const sooner = kept?.to.startsWith('/booking/') && !samePage(kept.to, trip.to) && kept.until < trip.until
  return sooner ? kept : trip
}
