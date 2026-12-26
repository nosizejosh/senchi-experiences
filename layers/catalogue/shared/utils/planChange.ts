/**
 * Reads a change to the plan from what the guest typed or said (#111, D40):
 * who is coming and the date. "Make it 6 people", "we're eight",
 * "next Sunday", "on the 14th", "13 March", "tomorrow". Pure and
 * unit-tested; never books or prices anything. Anything it can't read is
 * left alone, and the planner says what it can change.
 */
export interface PlanChange extends SaidWho { date?: string }
/** Who was said to be coming, and only what was said: `guests` is everyone. `whoAfter()` puts it on what is known already */
export interface SaidWho { guests?: number, adults?: number, children?: number, cot?: boolean }

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40 }
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

const iso = (d: Date) => d.toISOString().slice(0, 10)
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000)
const num = (s: string) => /^\d+$/.test(s) ? Number(s) : WORDS[s]

export function parsePlanChange(text: string, todayIso: string): PlanChange {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()} `
  const today = new Date(`${todayIso}T00:00:00Z`)
  const out: PlanChange = parseWho(t)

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

const LITTLE = '(?:(?:small|little|young) )?'
/**
 * Who is coming, from words (#111, #827, #957): "6 of us", "2 adults and 2
 * children", "four of us, two kids and a cot", "no children". The planner and
 * When and who both read it here. A child's party, a child-friendly place
 * and a baby shower say what the day is, not who comes.
 */
export function parseWho(text: string): SaidWho {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()} `
  const out: SaidWho = {}
  const n = `(\\d{1,3}|${Object.keys(WORDS).join('|')})`
  const read = (m: RegExpMatchArray | null) => {
    const v = m ? num(m[1]!) : undefined
    return v && v >= 1 && v <= 200 ? v : undefined
  }
  const all = read(t.match(new RegExp(` ${n} (?:people|persons|guests|of us|pax)\\b`))
    ?? t.match(new RegExp(` (?:make it|for|we re|we are|were) ${n}\\b(?! (?:am|pm|th|st|nd|rd|hours?|nights?|days?|adults?|${LITTLE}(?:child|children|kids?|baby|babies|infants?))\\b)`)))
  const adults = read(t.match(new RegExp(` ${n} adults?\\b`))) ?? (/ (?:an|a) adult /.test(t) ? 1 : undefined)
  const kids = read(t.match(new RegExp(` ${n} ${LITTLE}(?:child|children|kids?)\\b(?! (?:s|friendly|to friendly|party|birthday|menu)\\b)`)))
    ?? (new RegExp(` a ${LITTLE}(?:child|kid) (?!(?:s|friendly|to friendly|party|birthday) )`).test(t) ? 1 : undefined)
  const no = (what: string) => new RegExp(` (?:no|without|dont need|don t need|dont want|don t want|not) (?:(?:a|an|the|any|our) )?(?:${what}) `).test(t)
  if (all) out.guests = all
  if (adults) out.adults = adults
  if (no('child|children|kids?')) out.children = 0
  else if (kids) out.children = kids
  if (no('cot|baby|babies|infants?')) out.cot = false
  else if (/ (?:cot|cots|baby|babies|infants?) (?!(?:s|shower|showers|moon|bump|naming|birthday) )/.test(t)) out.cot = true
  return out
}

export type StopChange =
  | { remove: string }
  | { move: string, at: string }

const HOURS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
const IGNORED = new Set(['from', 'with', 'your', 'this', 'that', 'the', 'and', 'back', 'return'])
/** The words that name a stop. A number never does: "three of us" isn't the Family room for three (#993) */
const words = (s: string) => s.toLowerCase().match(/[a-z]+/g)?.filter(w => w.length >= 4 && !IGNORED.has(w) && !(w in WORDS)) ?? []

/**
 * A change to one stop, from words (shape it, D40): "move lunch to 3pm",
 * "lunch at half two"... keeps to clear forms: "remove/skip/drop/no <stop>"
 * and "<stop> at/to <time>". The stop is the one whose name shares the most
 * words with the text. Times: "3pm", "3:30 pm", "15:00", "at 3" (1 to 6
 * read as afternoon, 7 to 11 as morning).
 */
export function parseStopChange(text: string, stops: Array<{ product: string, label: string }>): StopChange | null {
  const said = ` ${text.toLowerCase()} `
  let best: { product: string, score: number } | null = null
  for (const s of stops) {
    const score = words(`${s.label} ${s.product.replace(/-/g, ' ')}`).filter(w => said.includes(w)).length
    if (score && (!best || score > best.score)) best = { product: s.product, score }
  }
  if (!best) return null
  if (/\b(remove|skip|drop|cancel|take out|no more|lose|without)\b|\bno [a-z]/.test(said)) return { remove: best.product }
  // Speech-to-text may write the hour in words: "to three pm", "at two o'clock" (#169)
  const spoken = said
    .replace(/\b(at|to|for|around)\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/, (_m, p: string, w: string) => `${p} ${HOURS.indexOf(w) + 1}`)
    .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?=\s*(?:am|pm|a\.m\.|p\.m\.|o'?\s?clock))/, w => String(HOURS.indexOf(w) + 1))
    .replace(/(\d)\s*o'?\s?clock/, '$1')
  const t = spoken.match(/\b(?:at|to|for|around)\s+(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?(?=\W)/)
    ?? spoken.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/)
  if (!t) return null
  let h = Number(t[1])
  const m = Number(t[2] ?? 0)
  const ampm = t[3]?.[0]
  if (ampm === 'p' && h < 12) h += 12
  else if (ampm === 'a' && h === 12) h = 0
  else if (!ampm && h >= 1 && h <= 6) h += 12
  if (h > 23 || m > 59 || m % 15) return null
  return { move: best.product, at: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` }
}

/**
 * What matters for the stay, from words (#207): "on a budget" or "cheap" is
 * a light spend, "a treat" or "luxury" a treat, "quiet" or "peaceful" a quiet
 * feel, "lively" or "party" a lively one. Only what was said; the rest is left
 * as it was.
 */
export function parseStayWish(text: string): { spend?: 'light' | 'middle' | 'treat', feel?: 'quiet' | 'lively' } {
  const t = text.toLowerCase()
  const out: { spend?: 'light' | 'middle' | 'treat', feel?: 'quiet' | 'lively' } = {}
  if (/\b(on a budget|budget|cheap(est|er)?|affordable|not too expensive|save money)\b/.test(t)) out.spend = 'light'
  else if (/\b(a treat|treat (ourselves|myself|us)|luxury|luxurious|splurge|spoil)\b/.test(t)) out.spend = 'treat'
  else if (/\b(mid(dle)?[- ]range|moderate)\b/.test(t)) out.spend = 'middle'
  if (/\b(quiet|peaceful|calm|tranquil)\b/.test(t)) out.feel = 'quiet'
  else if (/\b(lively|party|buzz(y|ing)?)\b/.test(t)) out.feel = 'lively'
  return out
}

/** Words that name a kind of stop, for adding by words (#111) */
const KIND_WORDS: Record<string, string[]> = {
  transfer: ['transfer', 'pick up', 'pickup', 'pick-up', 'driver', 'transport', 'ride'],
  meal: ['lunch', 'dinner', 'breakfast', 'food', 'meal', 'buffet', 'chef'],
  experience: ['boat', 'cruise', 'tour', 'hike', 'kayak', 'kayaking', 'activity'],
  day_pass: ['day pass', 'pool', 'resort'],
  stay_night: ['overnight', 'stay over', 'sleep over', 'lodge', 'hotel', 'room'],
  add_on: ['cake', 'decor', 'decoration', 'decorations', 'set-up', 'setup', 'flowers', 'balloons']
}
const hasWord = (said: string, w: string) => new RegExp(`(^|[^a-z])${w.replace(/[-]/g, '\\-')}($|[^a-z])`).exec(said)

/**
 * Things to add to the day, from words (#111, build your own): "a boat
 * cruise, then lunch". An option counts when a word of its name is said
 * (two points a word) or a word for its kind ("lunch" for food, one point);
 * each mention picks one option, the best (then the first listed), and
 * options already in the plan are left out. Up to three, in the order
 * they were said. Nothing when the guest says no ("skip", "no lunch").
 */
export function parseAddStops(text: string, options: Array<{ slug: string, name: string, kind: string | null }>, inPlan: Set<string> = new Set()): string[] {
  const said = text.toLowerCase()
  if (/\b(remove|skip|drop|cancel|take out|without|no)\b/.test(said)) return []
  const found: Array<{ slug: string, score: number, pos: number, key: string, order: number }> = []
  options.forEach((o, order) => {
    if (inPlan.has(o.slug)) return
    const hits = words(o.name).map(w => ({ w, m: hasWord(said, w) })).filter(x => x.m)
    if (hits.length) {
      found.push({ slug: o.slug, score: 2 * hits.length, pos: Math.min(...hits.map(h => h.m!.index)), key: hits.map(h => h.w).sort().join(' '), order })
      return
    }
    const kw = (KIND_WORDS[o.kind ?? ''] ?? []).map(w => ({ w, m: hasWord(said, w) })).find(x => x.m)
    if (kw) found.push({ slug: o.slug, score: 1, pos: kw.m!.index, key: kw.w, order })
  })
  const taken: typeof found = []
  for (const f of [...found].sort((a, b) => b.score - a.score || a.order - b.order)) {
    if (taken.some(t => t.slug === f.slug || t.key === f.key || f.key.split(' ').every(w => t.key.split(' ').includes(w)))) continue
    taken.push(f)
  }
  return taken.sort((a, b) => a.pos - b.pos).slice(0, 3).map(t => t.slug)
}
