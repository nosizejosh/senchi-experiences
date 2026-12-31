/**
 * The control room (#1088, D446): what each rule's number says against its
 * limit. Pure, so every colour is unit-tested; the server gives it the
 * measures (#1087) and the limits as they were on the day, and it works
 * nothing out from bookings itself.
 *
 * Red is a breach, in the rulebook's own words for it. Amber is close to one.
 * A number nobody has a limit for yet is `watch`, and a missing one is `none`
 * with why: neither is ever green. docs/code/75-control-room.md
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import { paperDue, paperNotice } from './riskDates'
import type { MeasureUnit } from '../measures/sums'
import { measureWords, wholeMonths } from '../measures/sums'

export type ControlState = 'red' | 'amber' | 'green' | 'watch' | 'none'
export const CONTROL_STATES: Record<ControlState, { label: string, says: string }> = {
  red: { label: 'Crossed', says: 'A limit is crossed. What to do about it is on the rule.' },
  amber: { label: 'Close', says: 'Inside the limit, and close to it.' },
  green: { label: 'Inside', says: 'Inside every limit it has.' },
  watch: { label: 'Watched', says: 'There is a number and nothing to hold it to today.' },
  none: { label: 'No number', says: 'Nothing can be said yet. The rule says why.' }
}
/** Worst first */
export const CONTROL_ORDER: ControlState[] = ['red', 'amber', 'green', 'watch', 'none']
/** Reasons for no number that mean a rule can't be told to be inside, rather than that nothing happened to count */
const CANT_SAY = new Set(['needs_costs', 'needs_cash', 'needs_spend', 'not_tested', 'no_date', 'no_scout_pay'])
/** Reasons that mean a part of the rule isn't built: said on its tile, and no fault of anyone's figures */
const UNBUILT = new Set(['not_kept', 'not_built'])
/** A line's place: one nobody can say about comes before the ones inside, so it is never hidden by them */
const rank = (l: Pick<ControlLine, 'state' | 'cantSay'>) => l.state === 'none' && l.cantSay ? 1.5 : CONTROL_ORDER.indexOf(l.state)
/** A rule's colour is its worst line's; it is inside only when every line that should say so does */
export const ruleControl = (lines: Array<Pick<ControlLine, 'state' | 'cantSay'>>): ControlState => lines.toSorted((a, b) => rank(a) - rank(b))[0]?.state ?? 'none'

export interface ControlRoomRules {
  [k: string]: number | string
  nearPercent: number
  trendDays: number
  staleDays: number
  staleHours: number
  stopSoonDays: number
  weekEnds: string
}
export const CONTROL_ROOM_RULES: RuleGroup<ControlRoomRules> = {
  key: 'control-room',
  title: 'Control room',
  intro: 'When a number counts as close to its limit, how far back a trend goes, and which day the week\'s summary ends on. The limits themselves are in System → Rules.',
  noun: 'the control room\'s settings',
  applies: 'Applies at once, to what the control room shows. No limit changes.',
  appliesTo: 'They apply at once.',
  fields: [
    { key: 'nearPercent', kind: 'number', label: 'Amber within', help: 'Of the limit; for a share, of the limit or of what is left to 100%, whichever is smaller. A 40% limit turns amber at 36%, and one of 90% at least does under 91%.', unit: 'percent', min: 0, max: 50 },
    { key: 'trendDays', kind: 'number', label: 'A trend goes back', unit: 'days', min: 14, max: 365 },
    { key: 'staleDays', kind: 'number', label: 'A number worked out each morning counts for', help: 'After that it is out of date, and its rule says so instead of a colour.', unit: 'days', min: 1, max: 14 },
    { key: 'staleHours', kind: 'number', label: 'One read each hour counts for', help: 'Quotes waiting, tomorrow\'s stops, AI spend and the others of how things stand.', unit: 'hours', min: 2, max: 24 },
    { key: 'stopSoonDays', kind: 'number', label: 'A stop date is close within', help: 'Amber from then on while its numbers aren\'t there.', unit: 'days', min: 7, max: 365 },
    { key: 'weekEnds', kind: 'choice', label: 'The week\'s summary ends on', help: 'Saturday has it ready for a Sunday brief.', options: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((label, i) => ({ value: String(i), label })) }
  ],
  defaults: { nearPercent: 10, trendDays: 90, staleDays: 2, staleHours: 3, stopSoonDays: 60, weekEnds: '6' }
}

/** One part of a measure's answer, as the series gives it */
export interface ControlPart { part: string, name: string | null, value: number | null, unit: string, top: number | null, bottom: number | null, why: string | null, words: string }
export interface ControlLine {
  part: string
  label: string
  state: ControlState
  value: string
  /** What it is held to, in words; null when there is nothing */
  limit: string | null
  /** The same as numbers, for a trend's line */
  at: number | null
  limitAt: number | null
  why: string | null
  /** No number because something is missing, so the rule can't be called inside */
  cantSay?: boolean
  /** A part of the rule nothing measures yet */
  unbuilt?: boolean
  /** The day its number is of, when it isn't the measure's own (a stop date that has passed) */
  day?: string
}

export type ControlLimits = Record<string, number | string | null>
export interface ControlAsk {
  limits: ControlLimits
  parts: ControlPart[]
  /** The measure's day, and the time it was read at, in minutes after midnight in Accra */
  day: string
  minute: number
  nearPercent: number
  stopSoonDays: number
  /** The latest days before and including this one, newest first, where a breach has to last (R8) */
  days?: ControlPart[][]
  /** The parts as they were on a stop date that has passed (R31) */
  onDate?: (day: string) => ControlPart[] | null
  /** Whether guests are asked how it was at all: the setting, and WhatsApp (R29) */
  asking?: boolean
  /** Today, which a date's days are counted from: the measure's own day is yesterday's */
  today?: string
  /** AI desks' monthly caps in pesewas (R32), and the mark their tests pass at (R33) */
  caps?: Record<string, number>
  mark?: { percent: number, wrongPrices: number }
}

const WHOLE = 10_000
/** How far from a limit counts as close: a share has less room near 100% than near the middle */
export function nearBand(limit: number, nearPercent: number, whole: number | null): number {
  const room = whole == null ? limit : Math.min(limit, whole - limit)
  return Math.max(0, room) * nearPercent / 100
}
const unitWords = (n: number, unit: string) => measureWords({ value: n, unit: unit as MeasureUnit, why: undefined })

type Words = (n: number) => string
interface Against { label: string, limit: number | null, whole?: number | null, words?: Words, limitWords?: string, /** At the limit is already over it */ atIsOver?: boolean, /** A second line past the first, named once it is crossed (R1's floor) */ further?: { limit: number, words: string } }
const bare = (p: ControlPart, label: string, more: Partial<ControlLine> = {}): ControlLine => ({ part: p.part, label, state: p.value == null ? 'none' : 'watch', value: p.words, limit: null, at: p.value, limitAt: null, why: p.value == null ? p.words : null, ...(p.value == null && CANT_SAY.has(p.why ?? '') ? { cantSay: true } : {}), ...(p.value == null && UNBUILT.has(p.why ?? '') ? { unbuilt: true } : {}), ...more })

function held(p: ControlPart | undefined, a: Against, near: number, side: 'most' | 'least'): ControlLine[] {
  if (!p) return []
  const words = a.words ?? (n => unitWords(n, p.unit))
  const value = p.value == null ? p.words : words(p.value)
  if (a.limit == null) return [bare(p, a.label, { value, limit: 'Not set' })]
  const limit = a.limitWords ?? `${side === 'most' ? 'At most' : 'At least'} ${words(a.limit)}`
  // More went back than came in: there is no share to give, and it is past any limit on one
  if (p.value == null) return [bare(p, a.label, { limit, limitAt: a.limit, ...(p.why === 'refunds_over_sales' ? { state: 'red' as const } : {}) })]
  const band = nearBand(a.limit, near, a.whole === undefined ? (p.unit === 'bp' ? WHOLE : null) : a.whole)
  const over = side === 'most' ? (a.atIsOver ? p.value >= a.limit : p.value > a.limit) : p.value < a.limit
  const close = band > 0 && (side === 'most' ? p.value >= a.limit - band : p.value < a.limit + band)
  const past = a.further && (side === 'most' ? p.value > a.further.limit : p.value < a.further.limit) ? a.further : null
  return [{ part: p.part, label: a.label, state: over ? 'red' : close ? 'amber' : 'green', value, limit: past?.words ?? limit, at: p.value, limitAt: past?.limit ?? a.limit, why: null }]
}

const num = (l: ControlLimits, k: string) => l[k] == null ? null : Number(l[k])
const percent = (l: ControlLimits, k: string) => { const n = num(l, k); return n == null ? null : n * 100 }
const cedis = percent
const nameOf = (p: ControlPart) => p.name ?? p.part.split(':').slice(1).join(' · ')
const perTen: Words = n => `${(n / 10).toFixed(1)} for every 10 trips`
const stars: Words = n => `${(n / 100).toFixed(2)} stars`
const months: Words = n => `${(n / 100).toFixed(1)} months`
export const controlClock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const daysIn = (day: string) => { const [y, m] = day.split('-').map(Number) as [number, number]; return new Date(Date.UTC(y, m, 0)).getUTCDate() }
export const daysApart = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

type Judge = (x: ControlAsk & { of: (part: string) => ControlPart | undefined, each: (prefix: string) => ControlPart[] }) => ControlLine[]

/** R8's kinds of trip, and the limit each has until its share can be measured */
const KINDS: Array<[string, string, string]> = [['day_out', 'A day out', 'dayOutCedis'], ['weekend', 'A weekend', 'weekendCedis'], ['group_trip', 'A group trip', 'groupTripCedis'], ['company_day', 'A company day', 'companyDayCedis'], ['hunt', 'A hunt', 'huntCedis']]
/**
 * One day of R8. Each channel, and each kind of trip it won, by its share of
 * what those bookings leave us; a kind whose share can't be measured by its
 * limit in cedis; bookings that lost money, and ads that won none, are over.
 * A campaign has no limit of its own, and is shown because it is what gets paused.
 */
function winning(parts: ControlPart[], limits: ControlLimits, near: number): ControlLine[] {
  const of = (part: string) => parts.find(p => p.part === part)
  const share = (p: ControlPart | undefined, label: string): ControlLine[] => {
    if (!p) return []
    // Nothing kept, and less than nothing: there is no share of it to give
    if (p.value == null) return (p.bottom ?? 0) < 0 ? [bare(p, label, { state: 'red', value: 'These bookings lost money', limit: `At most ${num(limits, 'maxPercent')}%`, limitAt: percent(limits, 'maxPercent'), why: null })] : []
    return held(p, { label, limit: percent(limits, 'maxPercent') }, near, 'most')
  }
  return [
    ...parts.filter(p => p.part.startsWith('channel:')).flatMap((c) => {
      const channel = c.part.slice('channel:'.length)
      if (c.why === 'no_bookings') return held({ ...c, value: c.top }, { label: `Ads on ${channel}, with no booking won`, limit: cedis(limits, 'dayOutCedis'), limitWords: `At most ${unitWords(cedis(limits, 'dayOutCedis') ?? 0, 'pesewas')} before one is won` }, near, 'most')
      if (c.value == null) return [bare(c, `Ads on ${channel}`)]
      return [...share(of(`share:${channel}`), `Ads on ${channel}, of what a booking leaves us`), ...KINDS.flatMap(([kind, name, key]) => {
        const cost = of(`${kind}:${channel}`)
        const known = share(of(`${kind}_share:${channel}`), `${name} by ${channel}, of what it leaves us`)
        return known.length ? known : held(cost, { label: `${name} by ${channel}`, limit: cedis(limits, key) }, near, 'most')
      })]
    }),
    ...parts.filter(p => p.part.startsWith('campaign:')).map(p => bare(p, `Campaign ${p.part.split(':').slice(1).reverse().join(' on ')}, for each booking`))
  ]
}

/** The one a whole is the largest, or the lowest, of: named, and leading to its own bookings */
const whose = (whole: ControlPart | undefined, ps: ControlPart[]) => whole && (ps.find(p => p.value != null && p.value === whole.value) ?? whole)
const each = (ps: ControlPart[], f: (p: ControlPart) => ControlLine[]) => ps.flatMap(f)

/**
 * How each measured rule is read. A rule whose measure waits for a part of
 * the app has none here, and `control-room.test.ts` fails one that is
 * measured and missing. The first line of the worst colour is the rule's own.
 */
export const CONTROL_JUDGES: Record<string, { /** The part whose days are the trend while no line has a number */ trend: string, /** What the trend is of, when it isn't the line's own number */ trendOf?: string, judge: Judge }> = {
  // The stops partners are still to be paid for are taken off, or the newest days look better than they are (D431)
  R1: { trend: 'once_listed', judge: x => held(x.of('once_listed'), { label: 'Kept of what guests spent', limit: percent(x.limits, 'minPercent'), further: { limit: percent(x.limits, 'floorPercent') ?? 0, words: `Never under ${num(x.limits, 'floorPercent')}%: the floor` } }, x.nearPercent, 'least') },
  // The limit is of the year the quarter's last month is in: a quarter of 2027 has none, whenever it is looked at
  R2: { trend: '', judge: (x) => {
    const year = Number(wholeMonths(x.day, 1).to.slice(0, 4))
    if (year < 2028) return x.parts.slice(0, 1).map(p => bare(p, 'Costs, of what we keep', { limit: 'No limit before 2028' }))
    const p = x.of('')
    // Costs, and nothing kept to cover them
    if (p?.why === 'no_margin') return [bare(p, 'Costs, of what we keep', { state: 'red', limit: `At most ${num(x.limits, year === 2028 ? 'max2028Percent' : 'max2029Percent')}%` })]
    return held(p, { label: 'Costs, of what we keep', limit: percent(x.limits, year === 2028 ? 'max2028Percent' : 'max2029Percent'), whole: null }, x.nearPercent, 'most')
  } },
  R3: { trend: '', judge: x => held(x.of(''), { label: 'Costs the cash would cover', limit: percent(x.limits, 'months'), words: months, further: { limit: percent(x.limits, 'pauseMonths') ?? 0, words: `Ads pause under ${months((num(x.limits, 'pauseMonths') ?? 0) * 100)}` } }, x.nearPercent, 'least') },
  R4: { trend: 'guest_price', judge: (x) => {
    const [line, first, second] = [cedis(x.limits, 'thresholdCedis')!, num(x.limits, 'firstPercent')!, num(x.limits, 'secondPercent')!]
    return ([['guest_price', 'Sales on the whole guest price'], ['margin', 'Sales on what we keep']] as const).flatMap(([part, label]) => {
      const p = x.of(part)
      const at = (p?.value ?? 0) >= line * second / 100 ? second : first
      return held(p, { label, limit: line * at / 100, limitWords: `Warn at ${unitWords(line * at / 100, 'pesewas')}, ${at}% of ${unitWords(line, 'pesewas')}`, atIsOver: true }, x.nearPercent, 'most')
    })
  } },
  R5: { trend: '', judge: x => [
    ...held(x.of(''), { label: 'Refunds, overall', limit: num(x.limits, 'maxBp') }, x.nearPercent, 'most'),
    ...each(x.each('partner'), p => held(p, { label: `Refunds, ${nameOf(p)}`, limit: percent(x.limits, 'partnerPercent') }, x.nearPercent, 'most'))
  ] },
  R6: { trend: '', judge: x => [
    ...(x.each('company').length ? [] : held(x.of(''), { label: 'The latest invoice, past its day', limit: num(x.limits, 'days') }, x.nearPercent, 'most')),
    ...each(x.each('company'), p => held(p, { label: `${nameOf(p)}, past its day`, limit: num(x.limits, 'days') }, x.nearPercent, 'most')),
    // Owing with no limit any more is over it
    ...each(x.each('used'), p => p.why === 'no_limit'
      ? [{ ...bare(p, `${nameOf(p)}, of its credit`), state: 'red', limit: 'No credit' }]
      : p.value == null ? [] : held(p, { label: `${nameOf(p)}, of its credit`, limit: WHOLE, whole: null, limitWords: 'At most all of it' }, x.nearPercent, 'most'))
  ] },
  R7: { trend: '', judge: (x) => { const p = whose(x.of(''), x.each('company')); return held(p, { label: p?.name ? `The largest company, ${p.name}` : 'The largest company', limit: percent(x.limits, 'maxPercent') }, x.nearPercent, 'most') } },
  R8: { trend: '', judge: (x) => {
    const today = winning(x.parts, x.limits, x.nearPercent)
    const wait = num(x.limits, 'days') ?? 1
    const before = (x.days ?? [x.parts]).slice(0, wait).map(parts => new Map(winning(parts, x.limits, x.nearPercent).map(l => [l.part, l.state])))
    if (!today.length) return x.parts.slice(0, 1).map(p => bare(p, 'A booking, by ads', p.why == null ? { value: 'No ads ran' } : {}))
    return today.map((l) => {
      if (l.state !== 'red') return l
      const stopped = before.findIndex(d => d.get(l.part) !== 'red')
      const run = Math.max(1, stopped < 0 ? before.length : stopped)
      return run >= wait ? l : { ...l, state: 'amber' as const, why: `Over for ${run} ${run === 1 ? 'day' : 'days'}; it is a breach after ${wait}` }
    })
  } },
  // A campaign is held to it as it is logged (#1097), so nothing here says that one runs too soon
  R9: { trend: '', judge: x => x.parts.filter(p => p.part === '').map(p => bare(p, 'The fewest ratings any product on sale has', { limit: `${num(x.limits, 'ratings')} before ads` })) },
  R10: { trend: '', judge: x => held(x.of(''), { label: 'Given away this month', limit: cedis(x.limits, 'budgetCedis') }, x.nearPercent, 'most') },
  R11: { trend: 'guests', judge: x => [
    ...held(x.of('guests'), { label: 'Guests who came back', limit: percent(x.limits, 'guestsPercent') }, x.nearPercent, 'least'),
    ...held(x.of('companies'), { label: 'Companies who came back', limit: percent(x.limits, 'companiesPercent') }, x.nearPercent, 'least')
  ] },
  R12: { trend: '', judge: x => [
    ...held(x.of(''), { label: 'New organisers', limit: (num(x.limits, 'per10Trips') ?? 0) * 10, words: perTen }, x.nearPercent, 'least'),
    ...x.parts.filter(p => p.part === 'people').map(p => bare(p, 'Of the people on one who had never planned a trip, the share who then did'))
  ] },
  R13: { trend: '', judge: x => held(x.of(''), { label: 'The longest a lead has gone without one', limit: num(x.limits, 'days') }, x.nearPercent, 'most') },
  R14: { trend: 'waiting', judge: x => held(x.of('waiting'), { label: 'The longest anyone has waited for a quote', limit: num(x.limits, 'alertHours'), atIsOver: true }, x.nearPercent, 'most') },
  // Held to the part of the month that has gone, or it would be red on the 1st of every month
  R15: { trend: '', judge: (x) => {
    const days = num(x.limits, 'companyDays')
    const month = days == null ? null : days * (num(x.limits, 'times') ?? 1)
    const today = month == null ? null : Math.floor(month * Number(x.day.slice(8, 10)) / daysIn(x.day))
    return held(x.of(''), { label: 'Company quotes out this month', limit: today, limitWords: `At least ${today} by now, ${month} in the month` }, x.nearPercent, 'least')
  } },
  R16: { trend: '', judge: (x) => { const p = whose(x.of(''), x.each('partner')); return held(p, { label: p?.name ? `The largest partner, ${p.name}` : 'The largest partner', limit: percent(x.limits, 'maxPercent') }, x.nearPercent, 'most') } },
  R17: { trend: '', judge: x => held(x.of(''), { label: 'On sale untried, or without a paper', limit: 0, limitWords: 'None' }, 0, 'most') },
  // An ask nobody answered in time is a no (D80), so a late one is in the share already
  R18: { trend: '', judge: x => [
    ...held(x.of(''), { label: 'Said yes to', limit: percent(x.limits, 'acceptedPercent') }, x.nearPercent, 'least'),
    ...each(x.each('partner'), p => held(p, { label: `Said yes to by ${nameOf(p)}`, limit: percent(x.limits, 'acceptedPercent') }, x.nearPercent, 'least'))
  ] },
  R19: { trend: '', judge: (x) => {
    const line = { limit: (num(x.limits, 'minTenths') ?? 0) * 10, whole: 500, words: stars, further: { limit: (num(x.limits, 'pauseTenths') ?? 0) * 10, words: `Think of a pause under ${stars((num(x.limits, 'pauseTenths') ?? 0) * 10)}` } }
    const triage = x.of('triage')
    return [
      ...(x.each('product').length ? each(x.each('product'), p => held(p, { ...line, label: nameOf(p) }, x.nearPercent, 'least')) : held(x.of(''), { ...line, label: 'The lowest average' }, x.nearPercent, 'least')),
      ...(triage ? [bare(triage, 'One or two stars, read by a person', { limit: `Within ${num(x.limits, 'triageHours')} hours` })] : [])
    ]
  } },
  R20: { trend: '', judge: x => x.each('partner').length
    ? each(x.each('partner'), p => held(p, { label: `${nameOf(p)}, to be paid`, limit: num(x.limits, 'days') }, x.nearPercent, 'most'))
    : held(x.of(''), { label: 'The longest wait to be paid', limit: num(x.limits, 'days') }, x.nearPercent, 'most') },
  R21: { trend: '', judge: x => x.each('partner').length
    ? each(x.each('partner'), p => held(p, { label: `${nameOf(p)}, last month`, limit: num(x.limits, 'perMonth') }, x.nearPercent, 'least'))
    : held(x.of(''), { label: 'The fewest a partner had last month', limit: num(x.limits, 'perMonth') }, x.nearPercent, 'least') },
  R22: { trend: '', judge: x => [
    ...held(x.of(''), { label: 'Each one tried in person last month', limit: cedis(x.limits, 'maxCedis') }, x.nearPercent, 'most'),
    ...held(x.of('first_time'), { label: 'First packs that passed, last month', limit: percent(x.limits, 'firstTimePercent') }, x.nearPercent, 'least')
  ] },
  // A gap in an open area is the breach, so a count at its least is enough, not close. Each open area and kind that is short has its line, by the first count that is: found, then bookable (#1298)
  R23: { trend: '', judge: (x) => {
    const share = x.of('')
    if (!share) return []
    const label = 'Open areas and kinds with enough to do'
    if (share.value == null) return [bare(share, label)]
    const cells = x.each('located').map(p => p.part.slice('located:'.length))
    const gaps = cells.flatMap((cell) => {
      const short = ([['located', 'found'], ['bookable', 'bookable']] as const)
        .map(([count, word]) => ({ p: x.of(`${count}:${cell}`), word, least: num(x.limits, count) }))
        .find(c => c.p?.value != null && c.least != null && c.p.value < c.least)
      return short?.p ? [{ ...bare(short.p, nameOf(short.p)), state: 'red' as const, value: `${short.p.value} ${short.word}`, limit: `At least ${short.least}`, limitAt: short.least }] : []
    })
    const enough = cells.length - gaps.length
    return [{ ...bare(share, label), state: gaps.length ? 'red' as const : 'green' as const, value: `${enough} of ${cells.length}`, limit: 'All of them', at: cells.length ? Math.round(enough * WHOLE / cells.length) : share.value, limitAt: WHOLE }, ...gaps]
  } },
  // Nothing waiting is the best there is, so then the longest answer lately says how we do (#1110)
  R24: { trend: '', judge: x => [
    ...held(x.of(''), { label: 'The longest a tip has waited', limit: num(x.limits, 'days') }, x.nearPercent, 'most'),
    ...held(x.of('answered'), { label: 'The longest answer in 30 days took', limit: num(x.limits, 'days') }, x.nearPercent, 'most')
  ] },
  // Over the share is held already: the tile says whose tips to read
  R25: { trend: '', judge: x => [
    ...(x.each('spotter').length ? each(x.each('spotter'), p => held(p, { label: `${nameOf(p)}, bad tips`, limit: percent(x.limits, 'maxPercent') }, x.nearPercent, 'most')) : held(x.of(''), { label: 'Bad tips', limit: percent(x.limits, 'maxPercent') }, x.nearPercent, 'most')),
    ...each(x.each('earned'), p => held(p, { label: `Given to ${nameOf(p)} this month`, limit: cedis(x.limits, 'rewardCapCedis') }, x.nearPercent, 'most'))
  ] },
  // Until the time to confirm by, a stop with no yes is only close
  R26: { trend: '', judge: (x) => {
    const p = x.of('')
    if (!p || p.value == null) return p ? [bare(p, 'Tomorrow\'s stops with no yes')] : []
    const by = num(x.limits, 'by') ?? 0
    const late = x.each('late').length
    return [{ ...bare(p, 'Tomorrow\'s stops with no yes'), state: p.value === 0 ? 'green' : x.minute >= by ? 'red' : 'amber', value: `${p.value} of ${p.bottom ?? p.value}`, limit: `None by ${controlClock(by)}`, limitAt: 0 }, ...(late ? [{ ...bare(p, 'Today\'s stops with no yes'), part: 'late', state: 'red' as const, value: String(late), limit: 'None', limitAt: 0 }] : [])]
  } },
  // Until it is checked in the morning, a pick-up without its driver is only close; an early one from its evening's check (#1112)
  R27: { trend: '', judge: (x) => {
    const [p, early] = [x.of(''), x.each('early')]
    if (!p || p.value == null) return p ? [bare(p, 'Today\'s pick-ups with no driver')] : []
    const [checkAt, eveAt] = [num(x.limits, 'checkAt') ?? 0, num(x.limits, 'eveAt') ?? 0]
    return [
      { ...bare(p, 'Today\'s guests without their driver'), state: p.value === 0 ? 'green' as const : x.minute >= checkAt ? 'red' as const : 'amber' as const, value: `${p.value} of ${p.bottom ?? p.value}`, limit: `None by ${controlClock(num(x.limits, 'by') ?? 0)}`, limitAt: 0 },
      ...(early.length ? [{ ...bare(p, 'Tomorrow\'s early starts without theirs'), part: 'early', state: x.minute >= eveAt ? 'red' as const : 'amber' as const, value: String(early.length), limit: `None by ${controlClock(eveAt)}`, limitAt: 0 }] : [])
    ]
  } },
  // Minutes, the slowest told or taken today; one nobody has answered is red once it is over (#1113)
  R28: { trend: '', judge: (x) => {
    const p = x.of('')
    const within = num(x.limits, 'minutes') ?? 0
    if (!p) return []
    if (p.value == null) return [bare(p, 'The slowest first answer today', { limit: `Within ${within} minutes` })]
    const waiting = x.each('incident').length
    return [{ ...bare(p, 'The slowest first answer today'), state: p.value > within ? 'red' as const : waiting ? 'amber' as const : 'green' as const, value: `${p.value} ${p.value === 1 ? 'minute' : 'minutes'}${waiting ? `, ${waiting} still waiting` : ''}`, limit: `Within ${within} minutes`, limitAt: null }]
  } },
  // Switched off, or with no WhatsApp to go by, nobody is asked: that is a choice, not a guest missed. `reply` is the rule's other measure (D431)
  R29: { trend: '', judge: x => [
    ...(x.asking === false ? x.parts.filter(p => p.part === '').map(p => bare(p, 'Guests asked how it was', { limit: 'Asking is switched off' })) : held(x.of(''), { label: 'Guests asked how it was', limit: WHOLE, limitWords: 'All of them' }, 0, 'least')),
    ...x.parts.filter(p => p.part === 'reply').map(p => p.value == null ? bare(p, 'Reviews answered', { limit: `Within ${num(x.limits, 'replyHours')} hours` }) : held(p, { label: 'The longest a review has waited', limit: num(x.limits, 'replyHours') }, x.nearPercent, 'most')[0]!)
  ] },
  R30: { trend: 'g1_bookings', trendOf: 'Paid bookings', judge: x => gatesOf(x.limits, x.parts).map((g) => {
    const [done, all] = [g.needs.filter(n => n.done).length, g.needs.length]
    return { part: g.needs[0]!.part ?? '', label: g.name, state: 'watch' as const, value: `${done} of ${all} met`, limit: null, at: done, limitAt: null, why: null }
  }) },
  R31: { trend: 'bookings', judge: x => stopsOf(x).map(s => ({ part: s.part, label: s.label, state: s.state, value: s.value, limit: s.limit, at: s.at, limitAt: s.limitAt, why: s.why, cantSay: s.state === 'none', ...(s.day ? { day: s.day } : {}) })) },
  // A desk with a cap of nothing never runs, so it isn't at its cap
  R32: { trend: 'concierge', judge: x => x.parts.flatMap(p => x.caps?.[p.part] === 0 ? [bare(p, p.name ?? p.part, { limit: 'It may spend nothing' })] : held(p, { label: p.name ?? p.part, limit: x.caps?.[p.part] ?? null, atIsOver: true }, x.nearPercent, 'most')) },
  R33: { trend: 'desk:guests', judge: x => [
    ...each(x.each('desk'), p => held(p, { label: nameOf(p), limit: (x.mark?.percent ?? 0) * 100 }, x.nearPercent, 'least')),
    ...each(x.each('wrong_prices'), p => p.value ? held(p, { label: `Wrong prices, ${nameOf(p)}`, limit: x.mark?.wrongPrices ?? 0, limitWords: 'None' }, 0, 'most') : [])
  ] },
  // The gateway refused each of these, so the rule held: worth reading, never a breach
  R34: { trend: '', judge: x => x.parts.filter(p => p.part === '' || p.value).map(p => ({ ...bare(p, p.part ? `Refused, ${nameOf(p)}` : 'Refused in 30 days'), state: p.value ? 'amber' as const : p.value == null ? 'none' as const : 'green' as const, limit: 'None', limitAt: 0 })) },
  R35: { trend: '', judge: x => x.parts.slice(0, 1).map(p => bare(p, 'Kept in by the code')) },
  R36: { trend: 'direct', judge: x => [
    ...held(x.of('direct'), { label: 'Direct', limit: percent(x.limits, 'directPercent') }, x.nearPercent, 'least'),
    ...each(x.each('channel'), p => held(p, { label: `By ${nameOf(p)}`, limit: percent(x.limits, 'outsidePercent') }, x.nearPercent, 'most'))
  ] },
  // A clock run out is a breach, one record is enough; so are too many late at once
  R37: { trend: '', judge: x => [
    ...held(x.of(''), { label: 'Running late', limit: num(x.limits, 'overdue') }, x.nearPercent, 'most'),
    ...([['contain', 'Not contained in time', `Within ${num(x.limits, 'containHours')} hours`], ['cause', 'No cause found in time', `Within ${num(x.limits, 'causeDays')} days`], ['close', 'Not closed in time', `Within ${num(x.limits, 'closeDays')} days`], ['check', 'Not checked in time', `At ${num(x.limits, 'checkDays')} days`]] as const).flatMap(([clock, label, limitWords]) => {
      const p = x.of(`late_${clock}`)
      return p?.value ? held(p, { label, limit: 0, limitWords }, 0, 'most') : []
    }),
    ...x.parts.filter(p => p.part === 'open').map(p => bare(p, 'Open')),
    ...x.parts.filter(p => p.part === 'recurred').map(p => bare(p, 'Came back after they were closed'))
  ] },
  // A paper inside its days is due, and so is a review past its own; one with no date may have lapsed already
  R38: { trend: 'review', judge: (x) => {
    const [review, lapse] = [num(x.limits, 'reviewDays') ?? 0, num(x.limits, 'lapseDays') ?? 0]
    const days = (n: number) => `${Math.abs(n)} ${Math.abs(n) === 1 ? 'day' : 'days'}`
    return [
      ...each(x.each('paper'), (p) => {
        const notice = paperNotice(lapse, p.bottom)
        if (p.value == null) return [bare(p, nameOf(p), { limit: `Said ${days(notice)} before` })]
        const state = paperDue(p.value, notice) ? 'red' as const : p.value <= notice + nearBand(notice, x.nearPercent, null) ? 'amber' as const : 'green' as const
        return [{ part: p.part, label: nameOf(p), state, value: p.value < 0 ? `Lapsed ${days(p.value)} ago` : p.value === 0 ? 'Lapses today' : `Lapses in ${days(p.value)}`, limit: `Said ${days(notice)} before`, at: p.value, limitAt: notice, why: null }]
      }),
      ...each(x.each('risk'), p => held(p, { label: `${nameOf(p)}, since its review`, limit: review }, x.nearPercent, 'most'))
    ]
  } },
  // At its limit our own list already answers, so the last one taken is the breach
  R39: { trend: '', judge: x => held(x.of(''), { label: 'Look-ups this month', limit: num(x.limits, 'lookups'), atIsOver: true }, x.nearPercent, 'most') }
}

/** A day of a rule's trend in words */
export const controlTrendWords = (id: string, value: number | null, unit: string | null): string =>
  value == null ? 'No number' : id === 'R3' ? months(value) : id === 'R12' ? perTen(value) : id === 'R19' ? stars(value) : unitWords(value, unit ?? 'count')

/** Every line of a rule, worst first, in the order it is read within a colour */
export function controlLines(id: string, ask: ControlAsk): ControlLine[] {
  const j = CONTROL_JUDGES[id]
  if (!j) return ask.parts.slice(0, 1).map(p => bare(p, 'Not measured yet'))
  const lines = j.judge({ ...ask, of: part => ask.parts.find(p => p.part === part), each: prefix => ask.parts.filter(p => p.part.startsWith(`${prefix}:`)) })
  return lines.map((l, i) => [l, i] as const).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([l]) => l)
}

// ---------------------------------------------------------------- the gates

export interface GateNeed { label: string, have: string, need: string, /** 0 to 1; null when nothing says */ far: number | null, done: boolean, part: string | null, why: string | null }
export interface ControlGate { id: string, name: string, needs: GateNeed[], /** The mean of its parts, one nobody can say about as none of it */ far: number, met: boolean }

/** Each gate and how far each thing it needs has come. All met never opens one: that is a person's decision (R30) */
export function gatesOf(limits: ControlLimits, parts: ControlPart[], /** Why none of them counts any more */ old: string | null = null): ControlGate[] {
  const need = (label: string, part: string, target: number, words?: Words): GateNeed => {
    const p = old ? undefined : parts.find(x => x.part === part)
    const say = words ?? (n => unitWords(n, p?.unit ?? 'count'))
    if (!p || p.value == null) return { label, have: 'Not known', need: say(target), far: null, done: false, part, why: old ?? p?.words ?? 'Not worked out yet' }
    return { label, have: say(p.value), need: say(target), far: target <= 0 ? 1 : Math.min(1, Math.max(0, p.value / target)), done: p.value >= target, part, why: null }
  }
  const n = (k: string) => Number(limits[k] ?? 0)
  const gate = (id: string, name: string, needs: GateNeed[]): ControlGate => ({ id, name, needs, far: needs.reduce((x, g) => x + (g.far ?? 0), 0) / needs.length, met: needs.every(g => g.done) })
  return [
    gate('G1', 'Gate 1', [need('Paid bookings', 'g1_bookings', n('g1Bookings')), need('Company days', 'g1_company_days', n('g1CompanyDays')), need('Ratings', 'g1_ratings', n('g1Ratings')), need('Kept of guest spend', 'g1_kept', n('g1KeptPercent') * 100)]),
    gate('G2', 'Gate 2', [need('Months in a row above break-even', 'g2_months', n('g2Months')), need('Partners tried in person', 'g2_partners', n('g2Partners')), need('Company accounts', 'g2_companies', n('g2Companies'))]),
    gate('G3', 'Gate 3', [need('Sales a month', 'g3_sales', n('g3SalesCedis') * 100), need('Days run without the owner', 'g3_days_without_owner', n('g3DaysWithoutOwner'), d => `${d} days`), { label: 'VAT', have: 'Not known', need: 'settling', far: null, done: false, part: null, why: 'A person says when it is; the app doesn\'t keep it' }])
  ]
}

// ---------------------------------------------------------------- the stop rules

export interface ControlStop { key: 'first' | 'second' | 'quarter' | 'reserve', part: string, label: string, state: ControlState, value: string, limit: string, /** The date, for the two that have one, and days to it (below 0: past) */ date: string | null, daysLeft: number | null, at: number | null, limitAt: number | null, why: string | null, /** The day its value is of, when a passed date was judged on it */ day: string | null }

/**
 * R31's two dates and two lines. A date that has passed is judged on what was
 * there that day: bookings that came later don't undo a stop. Moving the
 * date in System → Rules, with a reason, is how it is answered.
 */
export function stopsOf(x: Pick<ControlAsk, 'limits' | 'parts' | 'day' | 'today' | 'nearPercent' | 'stopSoonDays' | 'onDate'>): ControlStop[] {
  const l = x.limits
  const dated = (key: 'first' | 'second', date: string, label: string, needs: Array<[part: string, least: number, name: string]>): ControlStop => {
    // Judged on the day the numbers are of; the days left are counted from today
    const left = daysApart(x.day, date)
    const passed = left <= 0
    const then = left < 0 ? x.onDate?.(date) ?? null : null
    const from = then ?? x.parts
    const got = needs.map(([part, least, name]) => ({ part, least, name, p: from.find(p => p.part === part) }))
    const short = got.filter(g => g.p?.value != null && g.p.value < g.least)
    const unknown = got.filter(g => g.p?.value == null)
    const state: ControlState = short.length ? (passed ? 'red' : left <= x.stopSoonDays ? 'amber' : 'watch') : unknown.length ? 'none' : 'green'
    const first = short[0] ?? unknown[0] ?? got[0]!
    return {
      key, part: first.part, label, state, date, daysLeft: daysApart(x.today ?? x.day, date), day: then ? date : null,
      value: got.map(g => g.p?.value == null ? `${g.name[0]!.toUpperCase()}${g.name.slice(1)}: not known` : `${g.p.value} of ${g.least} ${g.name}`).join(', '), limit: `All of it by ${date}`, at: first.p?.value ?? null, limitAt: first.least,
      why: unknown.length ? unknown[0]!.p?.words ?? 'Not worked out yet' : left < 0 && !then ? 'As it is now: nothing was kept for the date itself' : null
    }
  }
  const line = (key: 'quarter' | 'reserve', part: string, label: string, limit: number, words?: Words): ControlStop => {
    const [h] = held(x.parts.find(p => p.part === part), { label, limit, words }, x.nearPercent, 'least')
    return { key, part, label, date: null, daysLeft: null, day: null, state: h?.state ?? 'none', value: h?.value ?? 'Not known', limit: h?.limit ?? '', at: h?.at ?? null, limitAt: limit, why: h ? h.why : 'Not worked out yet' }
  }
  return [
    dated('first', String(l.firstDay), 'First stop date', [['bookings', Number(l.firstBookings), 'paid bookings'], ['company_days', Number(l.firstCompanyDays), 'company days']]),
    dated('second', String(l.secondDay), 'Second stop date', [['months_above_break_even', 1, 'month above break-even']]),
    line('quarter', 'quarter_kept', 'Kept in the last quarter', Number(l.keptPercent) * 100),
    line('reserve', 'reserve', 'Costs the cash would cover', Number(l.reserveMonths) * 100, months)
  ]
}

// ---------------------------------------------------------------- the week

const at = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
/** The last whole week that ends on the day of the week chosen (0 is Sunday), up to `day` */
export function controlWeek(day: string, weekEnds: number): { from: string, to: string } {
  const back = (new Date(`${day}T00:00:00Z`).getUTCDay() - weekEnds + 7) % 7
  const to = at(day, -back)
  return { from: at(to, -6), to }
}
