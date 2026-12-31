/**
 * Corrective and preventive actions (#1126, D478, D479), the pure part: what
 * opens a record, its steps and clocks, what counts as something lasting, and
 * when a rule has been over its limit too long or too often. The clocks are
 * R37's own limits, read by whoever asks. docs/code/83-corrective-actions.md
 */
import type { ChoiceField, RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import { daysApart } from './controlRoom'
import { PLATFORM_OWNER } from './rulebook'

export type CorrectiveKind = 'rating' | 'refund' | 'chargeback' | 'rule' | 'test' | 'security' | 'answer' | 'incident'
/** `asks`: nothing in the app can show that it held, so its owner always says. The rest are measured where there is something to measure */
export const CORRECTIVE_KINDS: Record<CorrectiveKind, { label: string, opens: string, asks?: true }> = {
  rating: { label: 'Low rating', opens: 'A guest gives a stop as few stars as are set here, or fewer.' },
  refund: { label: 'Money back', opens: 'What went back on one booking because something went wrong reaches the amount set here.' },
  chargeback: { label: 'Chargeback', opens: 'A guest\'s bank or wallet takes a payment back through Paystack.', asks: true },
  rule: { label: 'A rule over its limit', opens: 'A rule stays over its limit too long, or crosses it too often.' },
  test: { label: 'Failed in-person test', opens: 'Somebody tries an experience in person and it isn\'t good to sell.' },
  security: { label: 'Security finding', opens: 'The weekly security scan lists something new.', asks: true },
  answer: { label: 'Wrong AI answer', opens: 'A sys-admin marks an answer the concierge gave a guest as wrong.', asks: true },
  incident: { label: 'Trip-day incident', opens: 'Something goes wrong on a trip day and is logged there.', asks: true }
}
export const KIND_LIST = Object.keys(CORRECTIVE_KINDS) as CorrectiveKind[]

export type CorrectiveStep = 'contain' | 'cause' | 'correct' | 'prevent' | 'check' | 'held' | 'void'
export const CORRECTIVE_STEPS: Record<CorrectiveStep, { label: string, asks: string }> = {
  contain: { label: 'Contain it', asks: 'What was done to stop it hurting anyone else today?' },
  cause: { label: 'Find the cause', asks: 'Why did it happen? Go past the first answer.' },
  correct: { label: 'Put it right', asks: 'What was done about this one: the guest, the partner, the page?' },
  prevent: { label: 'Stop it coming back', asks: 'What lasting thing changed, so that it can\'t happen the same way again?' },
  check: { label: 'Did it hold?', asks: 'It is closed. It is looked at again to see that it didn\'t come back.' },
  held: { label: 'It held', asks: 'It didn\'t come back.' },
  void: { label: 'Never happened', asks: 'What opened it didn\'t happen after all.' }
}
/** The steps somebody does, in order. The last one closes it */
export const DONE_BY_HAND = ['contain', 'cause', 'correct', 'prevent'] as const
export type HandStep = typeof DONE_BY_HAND[number]
export const isOpen = (step: string) => (DONE_BY_HAND as readonly string[]).includes(step)
export const nextStep = (s: HandStep): CorrectiveStep => DONE_BY_HAND[DONE_BY_HAND.indexOf(s) + 1] ?? 'check'

/** Fixed, so that three with the same one can be counted. The database holds the same list */
export const CORRECTIVE_CAUSES = {
  partner: 'The partner didn\'t do what was agreed',
  no_instruction: 'Nobody had written down what to do',
  not_followed: 'It was written down, and not followed',
  wrong_information: 'The guest or the partner was told something wrong, or not told',
  software: 'The app did something wrong',
  price_or_terms: 'The price or the terms were wrong or unclear',
  too_many: 'Too many people, or not enough time',
  outside: 'Something outside: the weather, the road, the network',
  dishonesty: 'Somebody was dishonest',
  something_else: 'Something else'
} as const
export type CorrectiveCause = keyof typeof CORRECTIVE_CAUSES
/** Two "something else"s have nothing in common to look at */
export const canRecur = (c: string) => c !== 'something_else'

/** What counts as something lasting (#1126). `picked`: the app has the change itself, so it is chosen from what really changed, never typed */
export const LASTING = {
  rule_limit: { label: 'A rule\'s limit', picked: true, help: 'Change it in System → Rules first, then choose it here.' },
  setting: { label: 'A setting', picked: true, help: 'Change it on its page first, then choose it here.' },
  partner_status: { label: 'A partner\'s status', picked: true, help: 'Pause or end the agreement, or have its instant booking paused, then choose it here.' },
  test: { label: 'A test', picked: false, help: 'Its name, and the pull request that added it.' },
  runbook_step: { label: 'A runbook step', picked: true, help: 'Change it in Trip days → Runbooks first, then choose it here.' },
  checklist_item: { label: 'A checklist item', picked: false, help: 'Which checklist, and which item.' }
} as const
export type LastingKind = keyof typeof LASTING

/** The database's own lengths */
export const CORRECTIVE_TEXT = { words: 1000, ref: 200 }
/** One of our own pull requests: `owner` is our page on GitHub, whatever the repository is called by then */
export const isPullRequest = (url: string, owner: string) => url.startsWith(`${owner}/`) && /^[\w.-]+\/pull\/\d+$/.test(url.slice(owner.length + 1))

/** Why typed text can't be kept whatever its length: it holds a guest's contact or name. `names` are the booking's own people */
export function guestProblem(text: string, hasContact: boolean, names: string[] = []): string | null {
  if (hasContact) return 'Leave phone numbers and email addresses out. The booking\'s code is enough.'
  return namesIn(text, names) ? 'Leave the guest\'s name out. The booking\'s code is enough.' : null
}
/** Why the words about a step can't be kept: too short or too long to be of use, or about a guest by name */
export function wordsProblem(words: string, hasContact: boolean, names: string[] = []): string | null {
  const w = words.trim()
  if (w.length < 10) return 'Say it in a sentence, so that it means something in a year.'
  if (w.length > CORRECTIVE_TEXT.words) return `At most ${CORRECTIVE_TEXT.words} letters.`
  return guestProblem(w, hasContact, names)
}
/** Whether a text has one of these people in it: the whole name, or any part of it written with a capital */
export function namesIn(text: string, names: string[]): boolean {
  const has = (w: string, flags = '') => new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, `u${flags}`).test(text)
  return names.some((n) => {
    const whole = n.trim().replace(/\s+/g, ' ')
    if (whole.length < 2) return false
    return has(whole, 'i') || whole.split(' ').filter(p => p.length >= 3).some(p => has(p[0]!.toUpperCase() + p.slice(1).toLowerCase()) || has(p.toUpperCase()))
  })
}

// ---------------------------------------------------------------- the clocks

/** R37's limits, as `ruleLimits('R37')` gives them */
export interface CorrectiveClocks { containHours: number, causeDays: number, closeDays: number, checkDays: number }
export const clocksOf = (l: Record<string, number | string | null>): CorrectiveClocks => ({ containHours: Number(l.containHours), causeDays: Number(l.causeDays), closeDays: Number(l.closeDays), checkDays: Number(l.checkDays) })
const HOUR = 3_600_000
const DAY = 24 * HOUR
/** How long after it closed it is looked at again: the days R37 leaves between closing one and checking it (30). At least one, whatever its limits are */
export const heldAfterDays = (c: CorrectiveClocks) => Math.max(1, c.checkDays - c.closeDays)

export interface Clocked { step: string, openedAt: Date, checkFrom: Date | null }
/**
 * When the step a record is at runs out; null when it is over. The check is
 * R37's day from opening, or a day after it could first be made when the
 * record closed late, so one that was late to close isn't late twice.
 */
export function dueAt(a: Clocked, c: CorrectiveClocks): Date | null {
  const from = (ms: number) => new Date(a.openedAt.getTime() + ms)
  if (a.step === 'contain') return from(c.containHours * HOUR)
  if (a.step === 'cause') return from(c.causeDays * DAY)
  if (a.step === 'correct' || a.step === 'prevent') return from(c.closeDays * DAY)
  if (a.step === 'check' && a.checkFrom) return new Date(Math.max(a.openedAt.getTime() + c.checkDays * DAY, a.checkFrom.getTime() + DAY))
  return null
}
export const isLate = (a: Clocked, c: CorrectiveClocks, now: Date) => { const d = dueAt(a, c); return !!d && now > d }
/** The clock a step is on, as R37 names them */
export const clockName = (step: string) => step === 'contain' ? 'contain' : step === 'cause' ? 'cause' : step === 'check' ? 'check' : 'close'

// ---------------------------------------------------------------- a rule over its limit

export interface RuleDay { day: string, state: string }
export interface RuleTrouble { /** What is kept so that it fires once */ key: string, on: string, how: 'long' | 'often', count: number }
export interface TroubleRules { redDays: number, breaches: number, breachDays: number }
/**
 * What a rule's days say. `long`: over its limit on so many days with no
 * clear one between. `often`: another crossing, and that makes so many inside
 * the window. A day nobody could say about neither starts, breaks nor adds to a run.
 *
 * `rules` gives the settings of a day (D267): each is judged by those of the
 * day it would have fired, so a lower one reaches into nothing that is over.
 *
 * `after` is the day a record about this rule was closed: only a day after it
 * can fire. A run that never stopped is counted again from the next day, or a
 * rule that stays red would pass its check. One more crossing is enough while
 * the ones before are still inside the window: that is the same trigger again.
 */
export function ruleTroubles(days: RuleDay[], rules: (day: string) => TroubleRules, after: string | null = null): RuleTrouble[] {
  const runs: string[][] = []
  let red = false
  for (const d of days.filter(d => d.state !== 'unknown').toSorted((a, b) => a.day.localeCompare(b.day))) {
    if (d.state === 'red' && !red) runs.push([d.day])
    else if (d.state === 'red') runs.at(-1)!.push(d.day)
    red = d.state === 'red'
  }
  const out: RuleTrouble[] = []
  for (const [i, run] of runs.entries()) {
    const mine = after ? run.filter(d => d > after) : run
    if (!mine.length) continue
    const fired = mine.findIndex((d, n) => n + 1 >= rules(d).redDays)
    if (fired >= 0) out.push({ key: `long:${mine[0]}`, on: mine[fired]!, how: 'long', count: fired + 1 })
    if (mine.length < run.length) continue
    const s = rules(run[0]!)
    const inside = runs.slice(0, i + 1).filter(x => daysApart(x[0]!, run[0]!) < s.breachDays).length
    if (inside >= s.breaches) out.push({ key: `often:${run[0]}`, on: run[0]!, how: 'often', count: inside })
  }
  return out
}

// ---------------------------------------------------------------- what may be changed

/** When a record opens, and when causes are looked at together (D267): settings on the page itself */
export const CORRECTIVE_RULES: RuleGroup = {
  key: 'corrective-actions',
  title: 'What opens a record',
  inSentence: 'what opens a record',
  intro: 'When a failure is big enough, or comes back often enough, to need its cause found. How long each step may take is R37\'s, in System → Rules.',
  applies: 'It applies to what happens from now on. What happened before is judged by what was set then, and open records stay open.',
  appliesTo: 'It applies to what happens from now on. Open records stay open.',
  fields: [
    { key: 'stars', kind: 'number', label: 'A rating of this many stars or fewer', unit: 'count', min: 1, max: 4 },
    { key: 'refundCedis', kind: 'number', label: 'Money back on one booking, from', help: 'Goodwill given by hand, money back because a partner said no, and a day staff called off with a full refund. A guest who cancels, a cheaper day and money paid twice don\'t count.', unit: 'cedis', min: 1, max: 50_000 },
    { key: 'redDays', kind: 'number', label: 'A rule over its limit for', unit: 'days', min: 2, max: 90 },
    { key: 'breaches', kind: 'number', label: 'Or crossing it this many times', unit: 'count', min: 2, max: 20 },
    { key: 'breachDays', kind: 'number', label: 'Crossings are counted over', unit: 'days', min: 7, max: 365 },
    { key: 'causeTimes', kind: 'number', label: 'Look at a cause when this many records have it', unit: 'count', min: 2, max: 20 },
    { key: 'causeDays', kind: 'number', label: 'Causes are counted over', unit: 'days', min: 7, max: 365 }
  ],
  defaults: { stars: 2, refundCedis: 500, redDays: 14, breaches: 3, breachDays: 90, causeTimes: 3, causeDays: 90 }
}

/** Who has the records of each kind (Josh, 30 Dec 2026: him for all, until somebody else is chosen). Someone who stops being a sys-admin gives them back to the platform's owner, as a rule's owner does (D430) */
export function correctiveOwners(people: Array<{ id: string, name: string }>, platformOwner: string): RuleGroup {
  const options: ChoiceField['options'] = [{ value: PLATFORM_OWNER, label: `${platformOwner} (the platform's owner)` }, ...people.map(p => ({ value: p.id, label: p.name }))]
  return {
    key: 'corrective-owners',
    title: 'Who has which records',
    inSentence: 'who has which records',
    intro: 'Its owner is told when one opens, runs late or needs checking.',
    applies: 'It applies at once, to the open ones too.',
    appliesTo: 'It applies at once, to the open ones too.',
    fields: KIND_LIST.map(k => ({ key: k, kind: 'choice' as const, label: CORRECTIVE_KINDS[k].label, options })),
    defaults: Object.fromEntries(KIND_LIST.map(k => [k, PLATFORM_OWNER]))
  }
}
