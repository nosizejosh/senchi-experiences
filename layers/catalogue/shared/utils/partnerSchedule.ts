/**
 * A partner's own days, start times and closed dates (#745, D325). Pure,
 * shared by the partner's page and the server: what may be saved, and a
 * change in the words the host reads.
 */
import { clashingRule, whenItRuns, type RuleShape } from './scheduleRules'

/** One set of days with the same start times, as the partner sends it; `id` null for a set it adds */
export interface PartnerRuleInput { id: string | null, days: number[], times: string[] }
export interface PartnerRuleNow extends RuleShape { id: string }

/** Technical limits (docs/code/55 section 4): sets of days on one product, and dates closed in one go */
export const PARTNER_RULES_MAX = 10
export const CLOSE_DATES_MAX = 62
/** Changes one partner may make in an hour: each emails every owner and admin of the host */
export const SCHEDULE_CHANGES_AN_HOUR = 30

const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/**
 * The sets of days as they would be: a set that was there keeps its places,
 * dates and nights; one that is added takes the places of the first and
 * starts today. Or why it can't be, in the partner's words.
 */
export function nextRules(now: PartnerRuleNow[], sent: PartnerRuleInput[], today: string): { rules: (RuleShape & { id: string | null })[] } | { error: string } {
  if (!sent.length) return { error: 'Keep at least one day. To stop for a while, close the dates instead.' }
  const rules: (RuleShape & { id: string | null })[] = []
  for (const s of sent) {
    const was = s.id ? now.find(r => r.id === s.id) : undefined
    if (s.id && !was) return { error: 'Your host changed these days since you opened them. Open this page again.' }
    if (!s.days.length) return { error: 'Choose at least one day in each set, or take the set off.' }
    // One sold without a set time stays that way; one with times never loses them by leaving the box empty
    if (!s.times.length && !(was && !was.startTimes.length)) return { error: 'Give at least one start time, like 09:00.' }
    const like = was ?? now[0]
    if (!like) return { error: 'Ask your host to set the first days: they say how many guests each time takes.' }
    const rule = { id: was?.id ?? null, daysOfWeek: [...new Set(s.days)].sort(), startTimes: [...new Set(s.times)].sort(), capacityPerSlot: like.capacityPerSlot, validFrom: was?.validFrom ?? today, validTo: was?.validTo ?? null, minNights: was?.minNights ?? null }
    const clash = clashingRule(rules, rule)
    if (clash) return { error: `${WEEKDAY[clash.daysOfWeek.find(d => rule.daysOfWeek.includes(d))!]} is in two sets of days. Keep it in one.` }
    rules.push(rule)
  }
  return { rules }
}

/** "Weekends at 10:00 and 14:00; Fridays at 16:00, until 2027-03-31" */
export const scheduleWords = (rules: Pick<RuleShape, 'daysOfWeek' | 'startTimes' | 'validFrom' | 'validTo'>[], today: string) =>
  rules.map(r => `${whenItRuns(r)}${r.validFrom > today ? `, from ${r.validFrom}` : ''}${r.validTo ? `, until ${r.validTo}` : ''}`).join('; ') || 'No days'

/** Every date from the first to the last, both included; null when the range isn't one */
export function datesBetween(from: string, to: string): string[] | null {
  const [a, b] = [Date.parse(`${from}T00:00:00Z`), Date.parse(`${to}T00:00:00Z`)]
  if (Number.isNaN(a) || Number.isNaN(b) || b < a || new Date(a).toISOString().slice(0, 10) !== from || new Date(b).toISOString().slice(0, 10) !== to) return null
  const out: string[] = []
  for (let t = a; t <= b && out.length <= CLOSE_DATES_MAX; t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10))
  return out
}
