/**
 * When and who, said in the guest's own words (#827, D352). Apart from
 * `stayNights.ts` so the pages, which only need its dates, don't download
 * the planner's word reader before the sheet is opened.
 */
import { parsePlanChange } from './planChange'
import { STAY_NIGHTS_MOST, quickAnswers, type WhenWho } from './stayNights'
import { STAY_GUESTS_MOST } from './stayWho'

const NUMBERS: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }
const NUM = `(\\d{1,2}|${Object.keys(NUMBERS).join('|')})`
const num = (s: string) => /^\d+$/.test(s) ? Number(s) : NUMBERS[s]!

/**
 * "Two nights from Friday for four of us", "next weekend, 2 adults and a
 * baby": what the planner reads (`parsePlanChange()`), plus nights, the
 * quick answers by name, children and a cot. Only what was said is given
 * back, kept inside what can be asked for; nothing said is null.
 */
export function parseStayWords(text: string, o: { today: string, earliest: string, latest: string, weekend: number[], midweek: number[] }): Partial<WhenWho> | null {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()} `
  const out: Partial<WhenWho> = {}
  const quick = quickAnswers(o)
  const named = / next weekend /.test(t) ? 'next-weekend' : / weekend /.test(t) ? 'this-weekend' : / (midweek|mid week) /.test(t) ? 'midweek' : null
  const plan = parsePlanChange(text, o.today)
  const said = t.match(new RegExp(` ${NUM} nights? `))
  if (plan.date && plan.date >= o.earliest && plan.date <= o.latest) out.date = plan.date
  else if (/ (tonight|today) /.test(t) && o.today >= o.earliest) out.date = o.today
  else if (named) {
    const r = quick.find(q => q.key === named)?.options[0]
    if (r) Object.assign(out, r)
  }
  if (/ a week /.test(t)) out.nights = 7
  if (said) out.nights = Math.min(Math.max(num(said[1]!), 1), STAY_NIGHTS_MOST)

  const kids = t.match(new RegExp(` ${NUM} (?:child|children|kid|kids)\\b`))
  const adults = t.match(new RegExp(` ${NUM} adults?\\b`))
  if (/ (cot|baby|infant) /.test(t)) out.cot = true
  if (kids) out.children = Math.min(num(kids[1]!), STAY_GUESTS_MOST - 1)
  // "Four of us, two children": the four are everyone
  const all = adults ? null : plan.guests ?? null
  if (adults) out.adults = Math.max(1, num(adults[1]!))
  else if (all) out.adults = Math.max(1, all - (kids && num(kids[1]!) < all ? num(kids[1]!) : 0))
  if (out.adults) out.adults = Math.min(out.adults, STAY_GUESTS_MOST - (out.children ?? 0))
  return Object.keys(out).length ? out : null
}
