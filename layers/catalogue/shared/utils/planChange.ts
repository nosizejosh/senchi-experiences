/**
 * Reads a change to the plan from what the guest typed or said (#111, D40):
 * the group size and the date, for now. "Make it 6 people", "we're eight",
 * "next Sunday", "on the 14th", "13 March", "tomorrow". Pure and
 * unit-tested; never books or prices anything. Anything it can't read is
 * left alone, and the planner says what it can change.
 */
export interface PlanChange { guests?: number, date?: string }

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40 }
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

const iso = (d: Date) => d.toISOString().slice(0, 10)
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000)
const num = (s: string) => /^\d+$/.test(s) ? Number(s) : WORDS[s]

export function parsePlanChange(text: string, todayIso: string): PlanChange {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()} `
  const today = new Date(`${todayIso}T00:00:00Z`)
  const out: PlanChange = {}

  const n = '(\\d{1,3}|' + Object.keys(WORDS).join('|') + ')'
  const g = t.match(new RegExp(` ${n} (people|persons|guests|adults|of us|pax)\\b`))
    ?? t.match(new RegExp(` (?:make it|for|we re|we are|were) ${n}\\b(?! (?:am|pm|th|st|nd|rd|hours?|nights?|days?))`))
  if (g) {
    const v = num(g[1]!)
    if (v && v >= 1 && v <= 200) out.guests = v
  }

  if (/ today /.test(t)) out.date = iso(today)
  else if (/ tomorrow /.test(t)) out.date = iso(addDays(today, 1))
  else {
    const day = t.match(/ (this |next )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday) /)
    const dm = t.match(new RegExp(` (\\d{1,2})(?:st|nd|rd|th)? (?:of )?(${MONTHS.join('|')}) `)) ?? null
    const md = t.match(new RegExp(` (${MONTHS.join('|')}) (\\d{1,2})(?:st|nd|rd|th)? `)) ?? null
    const onThe = t.match(/ (?:on )?the (\d{1,2})(?:st|nd|rd|th) /)
    if (day) {
      const target = DAYS.indexOf(day[2]!)
      let diff = (target - today.getUTCDay() + 7) % 7
      if (diff === 0) diff = 7
      if (day[1] === 'next ') diff += diff < 7 ? 7 : 0
      out.date = iso(addDays(today, diff))
    }
    else if (dm || md) {
      const dayN = Number(dm ? dm[1] : md![2])
      const month = MONTHS.indexOf(dm ? dm[2]! : md![1]!)
      let year = today.getUTCFullYear()
      const candidate = (y: number) => new Date(Date.UTC(y, month, dayN))
      if (candidate(year) < today) year++
      const d = candidate(year)
      if (d.getUTCMonth() === month) out.date = iso(d)
    }
    else if (onThe) {
      const dayN = Number(onThe[1])
      let d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), dayN))
      if (d < today) d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, dayN))
      if (d.getUTCDate() === dayN) out.date = iso(d)
    }
  }
  return out
}
