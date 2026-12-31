/**
 * Whether a playbook's limits are crossed (#1089, D449), pure so it is
 * unit-tested: a day's parts of the measure held against the rule's limits.
 *
 * **What can't be worked out is `unknown`, never a yes or a no:** it neither
 * starts a run nor ends one. A subject that is simply gone from the measure
 * (a company that owes nothing, a partner nobody asked) is `clear`.
 */
import { measureWords, type MeasureUnit, type WhyNot } from '../../shared/measures/sums'
import type { Playbook, Test } from './registry'

export interface Part { measure: string, day: string, part: string, value: number | null, unit: string, why: string | null }
export interface Crossed { measure: string, part: string, day: string, /** None when more went back than came in: `why` says so */ value: number | null, why?: string, unit: string, limit: number, /** In words, {name} still to be filled in */ says: string }
export interface Verdict { /** '' for the platform's own, else `partner:<id>`, `company:<id>` */ subject: string, state: 'crossed' | 'clear' | 'unknown', crossed: Crossed[] }
/** What is over now and wasn't when the run started: another line of the same rule, crossed since */
export const newlyCrossed = (had: Array<Pick<Crossed, 'measure' | 'part'>>, now: Crossed[]) => now.filter(c => !had.some(h => h.measure === c.measure && h.part === c.part))
export type Limits = Record<string, number | string | null>

/** More went back than came in: worse than any share there could be, so it is over a most and under a least */
const WORSE: string[] = ['refunds_over_sales'] satisfies WhyNot[]
/** Nothing there to be over or under */
const NOTHING: string[] = ['no_sales', 'no_stops', 'no_asks', 'no_companies', 'no_incidents', 'no_tips'] satisfies WhyNot[]

/** The line a test is held to, in the measure's unit; null when nobody has chosen it, or the test doesn't count yet */
function lineOf(t: Test, limits: Limits, day: string, minute: number): number | null {
  if ((t.from && day < t.from) || (t.until && day > t.until)) return null
  if (t.fromLimit && !(typeof limits[t.fromLimit] === 'string' && day >= String(limits[t.fromLimit]))) return null
  if (t.at && !(typeof limits[t.at] === 'number' && minute >= Number(limits[t.at]))) return null
  const key = (t.over ?? t.under)!
  const line = key === 'fixed' ? t.fixed! : limits[key]
  return typeof line === 'number' ? line * (t.times ?? 1) : null
}

function look(t: Test, p: Part, line: number): 'crossed' | 'clear' | 'unknown' {
  if (p.value == null) return WORSE.includes(p.why ?? '') ? 'crossed' : NOTHING.includes(p.why ?? '') ? 'clear' : 'unknown'
  return (t.reached && p.value === line) || (t.over ? p.value > line : p.value < line) ? 'crossed' : 'clear'
}

/** `partner:<id>` as the task's subject; `used:<id>` is a company's. A part of the platform's own measure is about nobody */
const subjectOf = (t: Test, part: string) => t.part.endsWith(':*') ? `${t.about ?? t.part.slice(0, -2)}:${part.split(':').slice(1).join(':')}` : ''

/**
 * Every subject the measure has today, and those of `open` runs it no longer
 * has. One subject with two limits crossed is one breach, with both reasons.
 * `minute` is the time of day in Accra, for a line that counts from a time.
 */
export function judge(p: Playbook, parts: Part[], limits: Limits, open: string[] = [], minute = 24 * 60): Verdict[] {
  const seen = new Map<string, { states: Array<'crossed' | 'clear' | 'unknown'>, crossed: Crossed[] }>()
  const at = (s: string) => seen.get(s) ?? seen.set(s, { states: [], crossed: [] }).get(s)!
  let missing = false
  for (const t of p.when) {
    const all = parts.filter(x => x.measure === t.measure)
    // Never measured, so nobody can say: not the same as measured and nothing there
    if (!all.length) { missing = true; continue }
    const mine = t.part.endsWith(':*') ? all.filter(x => x.part.startsWith(t.part.slice(0, -1))) : all.filter(x => x.part === t.part)
    for (const x of mine) {
      const line = lineOf(t, limits, x.day, minute)
      if (line == null) {
        // Over still, with its time of day not come yet today: a run already open waits, it isn't over
        const later = t.at && open.includes(subjectOf(t, x.part)) ? lineOf({ ...t, at: undefined }, limits, x.day, minute) : null
        if (later != null && look(t, x, later) === 'crossed') at(subjectOf(t, x.part)).states.push('unknown')
        continue
      }
      const state = look(t, x, line)
      const s = at(subjectOf(t, x.part))
      s.states.push(state)
      if (state === 'crossed') {
        const words = (v: number | null) => v == null ? 'more than all' : measureWords({ value: v, unit: x.unit as MeasureUnit })
        s.crossed.push({ measure: x.measure, part: x.part, day: x.day, value: x.value, ...(x.value == null && x.why ? { why: x.why } : {}), unit: x.unit, limit: line, says: t.says.replace('{value}', words(x.value)).replace('{limit}', words(line)) })
      }
    }
  }
  for (const s of open) at(s)
  return [...seen].map(([subject, s]) => ({
    subject,
    crossed: s.crossed,
    state: s.crossed.length ? 'crossed' : s.states.includes('unknown') || (!s.states.length && missing) ? 'unknown' : 'clear'
  }))
}
