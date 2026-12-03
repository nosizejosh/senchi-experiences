/**
 * Schedule rules (#28, #178): one rule per set of days with the same start
 * times and places. Two rules may not both cover the same weekday for
 * overlapping dates, or a Saturday would have two answers to "when and for
 * how many". Seasonal rules with separate date ranges are fine.
 */
export interface RuleShape {
  daysOfWeek: number[]
  startTimes: string[]
  capacityPerSlot: number
  validFrom: string
  validTo: string | null
  /** Stays: the fewest nights for an arrival on these days (#215) */
  minNights?: number | null
}

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** The first existing rule that covers one of the same weekdays on overlapping dates, or null */
export function clashingRule<T extends RuleShape>(existing: T[], candidate: RuleShape): T | null {
  const end = (r: RuleShape) => r.validTo ?? '9999-12-31'
  for (const r of existing) {
    const sharesDay = r.daysOfWeek.some(d => candidate.daysOfWeek.includes(d))
    const overlaps = r.validFrom <= end(candidate) && candidate.validFrom <= end(r)
    if (sharesDay && overlaps) return r
  }
  return null
}

/** "Sat, Sun · 10:00, 14:00 · 20 places" for messages and lists */
export function describeRule(r: RuleShape): string {
  const days = [...r.daysOfWeek].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map(d => DAY[d]).join(', ')
  return `${days} · ${r.startTimes.length ? r.startTimes.join(', ') : 'all day'} · ${r.capacityPerSlot} places${r.minNights && r.minNights > 1 ? ` · at least ${r.minNights} nights from these days` : ''}`
}

/** Why a new rule can't be added, in plain words, or null */
export function ruleClashMessage(existing: RuleShape[], candidate: RuleShape): string | null {
  const c = clashingRule(existing, candidate)
  if (!c) return null
  const same = JSON.stringify([...c.daysOfWeek].sort()) === JSON.stringify([...candidate.daysOfWeek].sort())
    && JSON.stringify(c.startTimes) === JSON.stringify(candidate.startTimes) && c.capacityPerSlot === candidate.capacityPerSlot
  const day = DAY[c.daysOfWeek.find(d => candidate.daysOfWeek.includes(d))!]
  return same
    ? `That rule is already there (${describeRule(c)}).`
    : `${day} already has a rule for those dates (${describeRule(c)}). Remove that one first, or give this one dates that don't overlap.`
}

const PLURAL = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays']
const listWords = (w: string[]) => w.length <= 1 ? (w[0] ?? '') : `${w.slice(0, -1).join(', ')} and ${w.at(-1)}`

/** For guests (#179): "Weekends at 10:00 and 14:00", "Mondays, Wednesdays and Fridays at 09:00", "Every day" */
export function whenItRuns(r: { daysOfWeek: number[], startTimes: string[] }): string {
  const set = new Set(r.daysOfWeek)
  const is = (d: number[]) => set.size === d.length && d.every(x => set.has(x))
  const days = set.size === 7
    ? 'Every day'
    : is([1, 2, 3, 4, 5]) ? 'Weekdays' : is([0, 6]) ? 'Weekends' : listWords([...set].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map(d => PLURAL[d]!))
  return r.startTimes.length ? `${days} at ${listWords([...r.startTimes].sort())}` : days
}
