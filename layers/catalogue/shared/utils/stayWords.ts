/**
 * When and who, said in the guest's own words (#827, D352). Apart from
 * `stayNights.ts` so the pages, which only need its dates, don't download
 * the planner's word reader before the sheet is opened.
 */
import { parsePlanChange } from './planChange'
import { addDays } from './stayDates'
import { STAY_NIGHTS_MOST, quickAnswers, weekendsAhead, type StayRange, type WhenWho } from './stayNights'

const NUMBERS: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }
const NUM = `(\\d{1,2}|${Object.keys(NUMBERS).join('|')})`
const num = (s: string) => /^\d+$/.test(s) ? Number(s) : NUMBERS[s]!

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const DAY = WEEKDAYS.join('|')
const MONTH = MONTHS.join('|')
/** "sat", "26 mar": written the way the sheet itself writes them */
const SHORT: Record<string, string> = { sun: 'sunday', mon: 'monday', tue: 'tuesday', tues: 'tuesday', wed: 'wednesday', thu: 'thursday', thur: 'thursday', thurs: 'thursday', fri: 'friday', sat: 'saturday', jan: 'january', feb: 'february', mar: 'march', apr: 'april', jun: 'june', jul: 'july', aug: 'august', sep: 'september', sept: 'september', oct: 'october', nov: 'november', dec: 'december' }
const between = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
const at = (y: number, m: number, d: number) => {
  const x = new Date(Date.UTC(y, m, d))
  return x.getUTCMonth() === m ? x.toISOString().slice(0, 10) : null
}

/** "26 march to 28", "26 to 28 march", "31 december to 2 january", with or without the year */
function twoDates(t: string, today: string): StayRange | null {
  const m = t.match(new RegExp(` (\\d{1,2}) (?:(${MONTH}) )?(?:\\d{4} )?(?:to|till|until|through) (\\d{1,2}) (?:(${MONTH}) )?(?:(20\\d\\d) )?`))
  if (!m || !(m[2] || m[4])) return null
  const [from, to] = [MONTHS.indexOf(m[2] ?? m[4]!), MONTHS.indexOf(m[4] ?? m[2]!)]
  const last = m[5] ? Number(m[5]) : null
  for (const y of last ? [from > to ? last - 1 : last] : [Number(today.slice(0, 4)), Number(today.slice(0, 4)) + 1]) {
    const a = at(y, from, Number(m[1]))
    const b = at(from > to ? y + 1 : y, to, Number(m[3]))
    if (a && b && a >= today && b > a) return { date: a, nights: between(a, b) }
  }
  return null
}

/** "First weekend of February", "a weekend in March", "the last weekend in May": whole weekends that start in that month */
function monthWeekend(t: string, o: { earliest: string, latest: string, weekend: number[] }): StayRange | null {
  const m = t.match(new RegExp(` (?:(first|second|third|fourth|last) )?weekend (?:in|of) (${MONTH}) `))
  if (!m) return null
  const all = weekendsAhead({ ...o, weeks: 53 }).filter(w => MONTHS[Number(w.date.slice(5, 7)) - 1] === m[2])
  const year = all[0]?.date.slice(0, 4)
  const same = all.filter(w => w.date.startsWith(year!))
  return (m[1] === 'last' ? same.at(-1) : same[['first', 'second', 'third', 'fourth'].indexOf(m[1] ?? 'first')]) ?? null
}

/**
 * "Two nights from Friday for four of us", "fri 26 to sun 28 march", "next
 * weekend, 2 adults and a baby": what the planner reads (`parsePlanChange()`),
 * plus a first and last day, nights, the quick answers by name, a month's
 * weekends, children and a cot. Only what was said is given back; nothing
 * said is null. A day it read but can't book is left out, never guessed.
 */
export function parseStayWords(text: string, o: { today: string, earliest: string, latest: string, weekend: number[], midweek: number[] }): Partial<WhenWho> & { cheapest?: true } | null {
  const t = ` ${text.toLowerCase().replace(/[’']/g, '').replace(/[-–→]/g, ' to ').replace(/[^a-z0-9 ]+/g, ' ').replace(/(\d)(?:st|nd|rd|th)\b/g, '$1').split(' ').filter(Boolean).map(w => SHORT[w] ?? w).join(' ').replace(new RegExp(`(?:${DAY}) (?=(?:the )?\\d)`, 'g'), '').replace(new RegExp(`(\\d) of (?=${MONTH})`, 'g'), '$1 ')} `
    // "March 26" is said the other way round too
    .replace(new RegExp(` (${MONTH}) (\\d{1,2})(?= )(?! (?:nights?|people|of us|adults?|guests?))`, 'g'), ' $2 $1')
  const out: Partial<WhenWho> & { cheapest?: true } = {}
  const plan = parsePlanChange(t, o.today)
  const said = t.match(new RegExp(` ${NUM} nights? `))
  const days = t.match(new RegExp(` (next )?(${DAY}) (?:to|till|until|through) (?:next )?(${DAY}) `))
  const year = t.match(new RegExp(` (\\d{1,2}) (${MONTH}) (20\\d\\d) `))
  const range = twoDates(t, o.today)
  const inside = (d?: string | null): d is string => !!d && d >= o.earliest && d <= o.latest
  /** A day was said: with none that can be booked, nothing else stands in for it */
  let named = true

  if (range) {
    if (inside(range.date)) Object.assign(out, range)
  }
  else if (days) {
    const from = parsePlanChange(` ${days[1] ?? ''}${days[2]} `, o.today).date
    if (inside(from)) Object.assign(out, { date: from, nights: (WEEKDAYS.indexOf(days[3]!) - WEEKDAYS.indexOf(days[2]!) + 7) % 7 || 7 })
  }
  else if (year) {
    const d = at(Number(year[3]), MONTHS.indexOf(year[2]!), Number(year[1]))
    if (inside(d)) out.date = d
  }
  else if (plan.date) {
    if (inside(plan.date)) out.date = plan.date
  }
  else if (/ tonight /.test(t)) {
    if (inside(o.today)) out.date = o.today
  }
  else if (new RegExp(` weekend (?:in|of) (?:${MONTH}) `).test(t)) Object.assign(out, monthWeekend(t, o))
  else if (/ (cheapest|cheaper|best value|lowest price) /.test(t)) out.cheapest = true
  else {
    const quick = quickAnswers(o)
    const key = / next weekend /.test(t) || / weekend after next /.test(t) ? 'next-weekend' : / (this|the|a|coming|for) weekend /.test(t) || /^ weekend /.test(t) ? 'this-weekend' : / (midweek|mid week|mid to week) /.test(t) ? 'midweek' : null
    const r = quick.find(q => q.key === key)?.options[0]
    if (r) Object.assign(out, / weekend after next /.test(t) ? { ...r, date: addDays(r.date, 7) } : r)
    named = !!key
  }
  if (out.date && !inside(out.date)) {
    delete out.date
    delete out.nights
  }
  // A day that can't be booked: say it wasn't caught, not "Got it" to the rest
  if (named && !out.date && !out.cheapest) return null
  if (/ a week /.test(t)) out.nights = 7
  if (said) out.nights = num(said[1]!)
  if (out.nights) out.nights = Math.min(Math.max(out.nights, 1), STAY_NIGHTS_MOST)

  const no = (what: string) => new RegExp(` (?:no|without|dont need|dont want|not) (?:(?:a|an|the|any|our) )?(?:${what}) `).test(t)
  const kids = t.match(new RegExp(` ${NUM} (?:child|children|kid|kids)\\b`))
  const adults = t.match(new RegExp(` ${NUM} adults?\\b`))
  if (no('cot|baby|infant')) out.cot = false
  else if (/ (cot|baby|infant) /.test(t)) out.cot = true
  if (no('child|children|kids?')) out.children = 0
  else if (kids) out.children = num(kids[1]!)
  // "Four of us, two children": the four are everyone. How many is too many is the sheet's to say
  const all = adults ? null : plan.guests ?? null
  if (adults) out.adults = Math.max(1, num(adults[1]!))
  else if (all) out.adults = Math.max(1, all - (kids && num(kids[1]!) < all ? num(kids[1]!) : 0))
  return Object.keys(out).length ? out : null
}
