import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { platformSetting, ruleMeasure } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { rulesKey } from '../../../shared/shared/utils/ruleSettings'
import { addDays } from '../../../catalogue/shared/utils/stayDates'
import { AI_DESK_RULES } from '../../../concierge/shared/utils/aiDeskRules'
import { AI_DESKS, AI_TEST_MARK, STAFF_DESK_IDS, type AiDeskId } from '../../../concierge/shared/utils/aiDesks'
import { getConciergeSettings } from '../../../concierge/server/utils/conciergeSettings'
import { waitingCounts } from '../../../concierge/server/utils/deskTasks'
import { ASK_HELP_RULES } from '../../../manual/shared/utils/askHelpRules'
import { missingEntries } from '../entries/entries'
import { moneyFor } from '../measures/money'
import { accraToday, namesOf, platformId, shown } from '../measures/series'
import { monthOf, monthSoFar } from '../../shared/measures/sums'
import { limitsToUse, RULEBOOK, ruleGroupFor, RULE_AREAS, type BusinessRule } from '../../shared/utils/rulebook'
import {
  CONTROL_JUDGES, CONTROL_ROOM_RULES, CONTROL_STATES, controlLines, controlWeek, daysApart, gatesOf, ruleControl, stopsOf,
  type ControlAsk, type ControlLimits, type ControlLine, type ControlPart, type ControlRoomRules, type ControlState
} from '../../shared/utils/controlRoom'
import { ruleLimitsOn, theRulebook } from './rulebook'

/**
 * The control room on the server (#1088, D446). It reads the measures' series
 * (#1087) and the rulebook's limits and judges one against the other; it
 * works no measure out again, so its figures are the ones the rules test.
 * Only this month's sales so far are asked for live, from the same sum.
 * docs/code/75-control-room.md
 */

/** The parts each measure had on its latest day up to `day`, by measure */
type AsOf = Map<string, { day: string, workedAt: Date, parts: ControlPart[] }>

/** Desks are named in code, not in the database */
function deskName(part: string): string | null {
  if (part === 'concierge') return 'The concierge'
  if (part === 'ask_help') return 'Ask Help'
  const [kind, id] = part.split(':')
  return kind === 'desk' || kind === 'wrong_prices' ? AI_DESKS[id as AiDeskId]?.name ?? null : null
}
const listed = async (rows: Array<typeof ruleMeasure.$inferSelect>): Promise<Array<{ row: typeof rows[number], part: ControlPart }>> => {
  const names = await namesOf(rows.map(r => r.part))
  return rows.map((row) => { const p = shown(row, names); return { row, part: { ...p, name: p.name ?? deskName(p.part) } } })
}
async function asOf(id: string, day: string, measures?: string[]): Promise<AsOf> {
  const only = measures ? sql`and measure in (${sql.join(measures.map(m => sql`${m}`), sql`, `)})` : sql``
  const rows = await getAdminDB().select().from(ruleMeasure)
    .where(and(eq(ruleMeasure.organizationId, id), sql`(${ruleMeasure.measure}, ${ruleMeasure.day}) in (select measure, max(day) from rule_measure where organization_id = ${id}::uuid and day <= ${day}::date ${only} group by measure)`)).orderBy(asc(ruleMeasure.part))
  return new Map([...Map.groupBy(await listed(rows), x => x.row.measure)].map(([m, xs]) => [m, { day: xs[0]!.row.day, workedAt: xs[0]!.row.workedAt, parts: xs.map(x => x.part) }]))
}
/** One measure's days, newest first, each with all its parts */
async function daysOf(id: string, measure: string, from: string, to: string): Promise<ControlPart[][]> {
  const rows = await getAdminDB().select().from(ruleMeasure).where(and(eq(ruleMeasure.organizationId, id), eq(ruleMeasure.measure, measure), sql`${ruleMeasure.day} between ${from}::date and ${to}::date`)).orderBy(sql`${ruleMeasure.day} desc`)
  return [...Map.groupBy(await listed(rows), x => x.row.day).values()].map(xs => xs.map(x => x.part))
}

/** Every rule's limits: as saved now, or as they were at the end of a day that has passed */
async function limitsOf(day: string, today: string): Promise<Map<string, ControlLimits>> {
  if (day < today) return new Map(await Promise.all(RULEBOOK.map(async r => [r.id, await ruleLimitsOn(r.id, day)] as const)))
  const key = (r: BusinessRule) => rulesKey(ruleGroupFor(r))
  const saved = new Map((await getAdminDB().select({ key: platformSetting.key, value: platformSetting.value }).from(platformSetting).where(inArray(platformSetting.key, RULEBOOK.map(key)))).map(x => [x.key, x.value as unknown]))
  return new Map(RULEBOOK.map(r => [r.id, limitsToUse(r, saved.get(key(r)))]))
}

/** What each AI desk may spend this month, by its part of `ai_spend`: as set now, whichever day is asked about */
async function deskCaps(): Promise<Record<string, number>> {
  const [{ settings }, help, ...desks] = await Promise.all([getConciergeSettings(), rulesNow(ASK_HELP_RULES), ...STAFF_DESK_IDS.map(async d => [`desk:${d}`, Number((await rulesNow(AI_DESK_RULES[d]!)).capCedis) * 100] as const)])
  return { concierge: settings.capCedis * 100, ask_help: Number(help.capCedis) * 100, ...Object.fromEntries(desks) }
}

const minuteOf = (d: Date) => d.getUTCHours() * 60 + d.getUTCMinutes()
export interface JudgedRule { id: string, state: ControlState, lines: ControlLine[], day: string | null, workedAt: string | null, /** Its number is older than it counts for */ stale: boolean }

/** Every rule judged as of the end of a day, or as things stand when it is today */
async function judge(id: string, day: string, today: string, s: ControlRoomRules) {
  const [as, limits, caps] = await Promise.all([asOf(id, day), limitsOf(day, today), deskCaps()])
  const stop = limits.get('R31')!
  const stops = as.get('stop_rules')
  const passed = [stop.firstDay, stop.secondDay].map(String).filter(d => stops && d < stops.day)
  const wonDays = Number(limits.get('R8')!.days ?? 1)
  const won = as.get('cost_to_win')
  const [then, recent] = await Promise.all([
    Promise.all(passed.map(async d => [d, (await daysOf(id, 'stop_rules', d, d))[0] ?? null] as const)),
    won ? daysOf(id, 'cost_to_win', addDays(won.day, 1 - wonDays), won.day) : []
  ])
  const onDate = (d: string) => new Map(then).get(d) ?? null
  const ask = (r: BusinessRule, found: { day: string, workedAt: Date, parts: ControlPart[] }): ControlAsk => ({
    limits: limits.get(r.id)!, parts: found.parts, day: found.day, minute: minuteOf(found.workedAt), nearPercent: s.nearPercent, stopSoonDays: s.stopSoonDays,
    caps, mark: AI_TEST_MARK, onDate, ...(r.id === 'R8' ? { days: recent } : {})
  })
  const rules = RULEBOOK.map((r): JudgedRule => {
    // R29's first measure waits for the part of the app that answers reviews; the second is worked out (D431)
    const measure = r.also && as.get(r.also) ? r.also : r.measure
    const found = as.get(measure)
    if (!found) return { id: r.id, state: 'none', lines: [{ part: '', label: r.name, state: 'none', value: 'Not worked out yet', limit: null, at: null, limitAt: null, why: r.waits ? `Waits for a part of the app that isn't built yet (${r.waits})` : 'The next run works it out' }], day: null, workedAt: null, stale: false }
    const stale = daysApart(found.day, day) > s.staleDays
    const lines = controlLines(r.id, ask(r, found)).map(l => stale ? { ...l, state: 'none' as const, why: `Last worked out for ${found.day}, so it is out of date` } : l)
    return { id: r.id, state: ruleControl(lines), lines, day: found.day, workedAt: found.workedAt.toISOString(), stale }
  })
  const gates = as.get('gates')
  const old = rules.find(r => r.id === 'R31')!.stale
  return {
    rules, as, caps,
    gates: gatesOf(limits.get('R30')!, gates?.parts ?? []), gatesDay: gates?.day ?? null,
    stops: stopsOf({ limits: stop, parts: stops?.parts ?? [], day: stops?.day ?? day, nearPercent: s.nearPercent, stopSoonDays: s.stopSoonDays, onDate })
      .map(x => old ? { ...x, state: 'none' as const, why: `Last worked out for ${stops!.day}, so it is out of date` } : x)
  }
}
type Judged = Awaited<ReturnType<typeof judge>>

/** This month's sales so far, up to `day`, against what a month needs to cover its costs (R30's break-even, at the last three whole months' own rates) */
async function sales(as: AsOf, day: string) {
  const { spentPesewas } = await moneyFor(null, monthSoFar(day))
  const even = as.get('gates')?.parts.find(p => p.part === 'break_even_sales')
  return { month: monthOf(day), to: day, salesPesewas: spentPesewas, breakEvenPesewas: even?.value ?? null, why: even?.value == null ? even?.words ?? 'Not worked out yet' : null }
}
/** Each AI desk's month against its cap (R32) */
const desksOf = (j: Judged) => (j.as.get('ai_spend')?.parts ?? []).map(p => ({ part: p.part, name: p.name ?? p.part, spentPesewas: p.value ?? 0, capPesewas: j.caps[p.part] ?? null, state: j.rules.find(r => r.id === 'R32')!.lines.find(l => l.part === p.part)?.state ?? 'none' }))

export interface ControlTask { label: string, to: string }
/**
 * What a rule has already opened for a person: the tasks and approvals its
 * tile leads to. AI work a desk couldn't do waits in System → AI desks today
 * (D435). The playbooks (#1089) and the approvals inbox (#1090) add theirs
 * here, by the rule's id, and nothing else has to change.
 */
export async function controlRoomTasks(): Promise<Record<string, ControlTask[]>> {
  const waiting = Object.values(await waitingCounts()).reduce((n, x) => n + x, 0)
  return waiting ? { R32: [{ label: waiting === 1 ? '1 piece of AI work waits for a person' : `${waiting} pieces of AI work wait for a person`, to: 'ai-desks' }] } : {}
}

/** The days of the number each tile shows, oldest first: its worst line's, so the trend and the number are of the same thing */
async function trends(id: string, rules: JudgedRule[], today: string, days: number) {
  const wanted = RULEBOOK.flatMap((r) => {
    const top = rules.find(x => x.id === r.id)?.lines[0]
    return CONTROL_JUDGES[r.id] ? [{ id: r.id, measure: r.also ?? r.measure, part: top?.at != null ? top.part : CONTROL_JUDGES[r.id]!.trend }] : []
  })
  const rows = await getAdminDB().select({ measure: ruleMeasure.measure, part: ruleMeasure.part, day: ruleMeasure.day, value: ruleMeasure.value, unit: ruleMeasure.unit }).from(ruleMeasure)
    .where(and(eq(ruleMeasure.organizationId, id), sql`${ruleMeasure.day} between ${addDays(today, 1 - days)}::date and ${today}::date`, sql`(${ruleMeasure.measure}, ${ruleMeasure.part}) in (${sql.join(wanted.map(w => sql`(${w.measure}, ${w.part})`), sql`, `)})`)).orderBy(asc(ruleMeasure.day))
  return new Map(wanted.map((w) => {
    const mine = rows.filter(r => r.measure === w.measure && r.part === w.part)
    return [w.id, { part: w.part, unit: mine[0]?.unit ?? null, days: mine.map(r => ({ day: r.day, value: r.value })) }]
  }))
}

/** Everything System → Control room shows */
export async function theControlRoom() {
  const [id, s, today] = [await platformId(), await rulesNow(CONTROL_ROOM_RULES), accraToday()]
  if (!id) throw createError({ statusCode: 503, statusMessage: 'The platform\'s own organisation isn\'t there yet' })
  const j = await judge(id, today, today, s)
  const [book, lines, tasks, missing] = await Promise.all([theRulebook(), trends(id, j.rules, today, s.trendDays), controlRoomTasks(), missingEntries(today)])
  const rules = j.rules.map((r) => {
    const b = book.rules.find(x => x.id === r.id)!
    const trend = lines.get(r.id)
    const held = r.lines.find(l => l.part === trend?.part)
    return {
      ...r, name: b.name, area: b.area, response: b.response, measures: b.measures, checked: b.checked, owner: b.owner, block: b.block, levels: b.levels, except: b.except, kept: b.kept,
      measure: (x => x.also ?? x.measure)(RULEBOOK.find(x => x.id === r.id)!), trendOf: CONTROL_JUDGES[r.id]?.trendOf ?? null,
      trend: trend?.days.length ? { ...trend, label: CONTROL_JUDGES[r.id]!.trendOf ?? held?.label ?? null, limitAt: held?.limitAt ?? null, limit: held?.limit ?? null } : null,
      tasks: tasks[r.id] ?? []
    }
  })
  return {
    today, states: CONTROL_STATES, areas: RULE_AREAS, trendDays: s.trendDays,
    rules, gates: j.gates, gatesDay: j.gatesDay, stops: j.stops, sales: await sales(j.as, today), desks: desksOf(j),
    missing: missing.costs.length + missing.cash.length + missing.spend.length
  }
}
export type ControlRoom = Awaited<ReturnType<typeof theControlRoom>>

/**
 * One week in statuses, for the Sunday brief (#1088): each rule as it stood at
 * the end of the week and of the one before, by the limits of those days, what
 * changed, and what to do about each red. The ops API (#1092) reads this
 * function; `day` is any day, and the week is the last one that had ended by it.
 */
export async function controlRoomWeek(day?: string) {
  const [id, s, today] = [await platformId(), await rulesNow(CONTROL_ROOM_RULES), accraToday()]
  if (!id) throw createError({ statusCode: 503, statusMessage: 'The platform\'s own organisation isn\'t there yet' })
  const week = controlWeek(day && day < today ? day : addDays(today, -1), Number(s.weekEnds))
  const [now, before] = [await judge(id, week.to, today, s), await judge(id, addDays(week.from, -1), today, s)]
  const rules = now.rules.map((r) => {
    const b = RULEBOOK.find(x => x.id === r.id)!
    const top = r.lines[0]
    const was = before.rules.find(x => x.id === r.id)!.state
    return { id: r.id, name: b.name, state: r.state, was, changed: was !== r.state, says: top ? { label: top.label, value: top.value, limit: top.limit, why: top.why } : null, day: r.day, ...(r.state === 'red' ? { response: b.response } : {}) }
  })
  const count = (x: Array<{ state: ControlState }>) => Object.fromEntries((Object.keys(CONTROL_STATES) as ControlState[]).map(k => [k, x.filter(r => r.state === k).length])) as Record<ControlState, number>
  return { ...week, counts: count(rules), before: count(before.rules), rules, gates: now.gates, stops: now.stops, sales: await sales(now.as, week.to), desks: desksOf(now) }
}
