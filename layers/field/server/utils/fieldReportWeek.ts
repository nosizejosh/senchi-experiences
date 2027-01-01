import { and, asc, desc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm'
import { booking, fieldReport, platformSetting, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesEras, rulesNow } from '~~/server/utils/ruleSettings'
import { eraAt } from '../../../shared/shared/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { AI_REFUSALS, type AiRefusal } from '../../../concierge/shared/utils/aiDesks'
import { askDesk } from '../../../concierge/server/utils/aiGateway'
import { leaveTask } from '../../../concierge/server/utils/deskTasks'
import { DESK_PROMPTS } from '../../../concierge/server/prompts/index'
import { siteBrand } from '../../../themes/shared/utils/siteBrand'
import { isSorted, KINDS_SORTED, NOT_SORTED, readGroups, reportLines, SORT_DAYS, SORT_LIMITS, sortQuestion, TOGETHER, type SortedReport, type SortKept, type SortShown } from '../../shared/utils/fieldReportGroups'
import type { ReportKind } from '../../shared/utils/fieldReports'
import { FIELD_REPORT_RULES } from '../../shared/utils/fieldReportRules'
import { platformOrg } from './scoutAccess'

/**
 * The week's field reports, sorted by the Supply desk (#1328, D540): which go
 * together, as a draft a sys-admin reads beside the reports. It answers,
 * closes and tells nobody anything. Only the last sorting is kept, in the
 * settings table by our organisation's id: ids and headings, never a word a
 * scout typed. docs/code/88-field-reports.md
 */
export const FIELD_WEEK_QUEUE = 'field.reports-week'
const before = (d: Date, days: number) => { const b = new Date(d); b.setUTCDate(b.getUTCDate() - days); return b }
/** Midnight as the week began, so a job that runs days late still sorts the whole week before */
const thisMonday = (now: Date) => { const d = new Date(`${now.toISOString().slice(0, 10)}T00:00:00Z`); return before(d, (d.getUTCDay() + 6) % 7) }
const keyOf = (orgId: string) => `field-reports.week@${orgId}`
const readKept = async (orgId: string) => (await getAdminDB().select({ value: platformSetting.value }).from(platformSetting).where(eq(platformSetting.key, keyOf(orgId))).limit(1))[0]?.value as SortKept | undefined
export const sortingOn = async () => { const r = await rulesNow(FIELD_REPORT_RULES); return r.open === 'on' && r.weekly === 'on' }

/** The names we know that a scout may have typed: our own people who report, and guests with a trip around those days. They never go to a model (D239) */
async function knownNames(reports: Array<{ scoutId: string | null }>, from: Date, to: Date): Promise<string[]> {
  const db = getAdminDB()
  const day = (d: Date) => d.toISOString().slice(0, 10)
  const scouts = [...new Set(reports.flatMap(r => r.scoutId ? [r.scoutId] : []))]
  const [ours, guests] = await Promise.all([
    scouts.length ? db.select({ name: user.name }).from(user).where(inArray(user.id, scouts)) : [],
    db.selectDistinct({ name: booking.contactName }).from(booking).where(and(isNull(booking.forgottenAt), gte(booking.onDate, day(before(from, SORT_DAYS.around))), lt(booking.onDate, day(before(to, -SORT_DAYS.around)))))
  ])
  return [...ours, ...guests].flatMap(r => r.name ? [r.name] : [])
}

/** Monday's job, to the end of Sunday; or now, for the seven days to this moment. Off, nothing. What it says is for the log: counts alone */
export async function sortWeek(byHand: boolean, now = new Date()): Promise<string> {
  if (!await sortingOn()) return 'off'
  const db = getAdminDB()
  const org = await platformOrg()
  const to = byHand ? now : thisMonday(now)
  const from = before(to, SORT_DAYS.week)
  // Only what reached us while this was on: switching it on sends nothing older anywhere (D267)
  const eras = await rulesEras(FIELD_REPORT_RULES)
  const rows = (await db.select({ id: fieldReport.id, kind: fieldReport.kind, note: fieldReport.note, scoutId: fieldReport.scoutId, at: fieldReport.createdAt }).from(fieldReport)
    .where(and(eq(fieldReport.organizationId, org.id), inArray(fieldReport.kind, [...KINDS_SORTED]), gte(fieldReport.createdAt, from), lt(fieldReport.createdAt, to))).orderBy(asc(fieldReport.createdAt)))
    .flatMap(r => r.note?.trim() && isSorted(r.kind) && eraAt(eras, r.at).weekly === 'on' ? [{ ...r, kind: r.kind, note: r.note }] : [])
  const given = rows.slice(0, SORT_LIMITS.reports)
  const keep = async (k: Pick<SortKept, 'why'> & Partial<SortKept>) => {
    const value: SortKept = { from: from.toISOString(), to: to.toISOString(), madeAt: now.toISOString(), groups: [], left: rows.slice(given.length).map(r => r.id), steering: [], refusal: null, readAt: null, readBy: null, ...k }
    await db.insert(platformSetting).values({ key: keyOf(org.id), value, updatedAt: now }).onConflictDoUpdate({ target: platformSetting.key, set: { value, updatedAt: now } })
    await trace({ action: 'field_report.sorted', kind: 'system', level: 'platform', outcome: k.why && k.why !== 'few' ? 'failure' : 'success', facts: { items: given.length, made: value.groups.length, byHand } })
  }
  if (given.length < SORT_LIMITS.least) {
    await keep({ why: 'few', left: rows.map(r => r.id) })
    return 'too few'
  }
  const all = { left: rows.map(r => r.id) }
  const answer = await askDesk({
    desk: 'supply',
    prompt: 'supply.reports',
    context: { siteName: siteBrand().name, today: now.toISOString().slice(0, 10) },
    history: [{ role: 'user', text: sortQuestion(given.length) }],
    // Theirs, in the same words its test set uses, with no tool at all (D437)
    outside: [{ what: 'something your colleague pasted', text: reportLines(given, await knownNames(given, from, to)) }],
    tools: [],
    exec: async () => '',
    about: { type: 'field_report_week', id: to.toISOString().slice(0, 10) }
  }).catch((e: Error) => {
    console.error(`[field] the Supply desk failed: ${String(e.message ?? e).split('\n')[0]!.slice(0, 160)}`)
    return null
  })
  if (answer?.refused) {
    await keep({ why: 'refused', refusal: answer.refused, ...all })
    return `refused: ${answer.refused}`
  }
  const sorted = readGroups(answer?.reply ?? '', given.length)
  if (!sorted) {
    // The gateway left a task when there was no answer; one that can't be read is a person's too
    if (answer?.reply) await leaveTask({ desk: 'supply', why: 'failed', title: DESK_PROMPTS['supply.reports'].job, about: { type: 'field_report_week', id: to.toISOString().slice(0, 10) } })
    await keep({ why: 'no_answer', ...all })
    return 'no answer'
  }
  const ids = (ns: number[]) => ns.map(n => given[n - 1]!.id)
  await keep({ why: null, groups: sorted.groups.map(g => ({ about: g.about, reports: ids(g.numbers) })), left: [...ids(sorted.left), ...rows.slice(given.length).map(r => r.id)], steering: ids(sorted.steering) })
  return `${given.length} reports in ${sorted.groups.length} groups`
}

/** The last sorting for the page, each report as it is now: one deleted or cleared since shows nothing it had */
export async function sortedWeek(): Promise<SortShown | null> {
  const db = getAdminDB()
  const org = await platformOrg()
  const k = await readKept(org.id)
  if (!k) return null
  const rows = await db.select({ id: fieldReport.id, kind: fieldReport.kind, at: fieldReport.createdAt, note: fieldReport.note, closedAt: fieldReport.closedAt }).from(fieldReport)
    .where(and(eq(fieldReport.organizationId, org.id), gte(fieldReport.createdAt, new Date(k.from)), lt(fieldReport.createdAt, new Date(k.to)))).orderBy(desc(fieldReport.createdAt))
  const now = new Map(rows.map(r => [r.id, { id: r.id, kind: r.kind as ReportKind, at: r.at.toISOString(), note: r.note, closed: !!r.closedAt, steering: k.steering.includes(r.id) } satisfies SortedReport]))
  const of = (ids: string[]) => ids.flatMap(id => now.get(id) ?? [])
  const placed = new Set([...k.groups.flatMap(g => g.reports), ...k.left])
  const [reader] = k.readBy ? await db.select({ name: user.name }).from(user).where(eq(user.id, k.readBy)).limit(1) : []
  return {
    from: k.from, to: k.to, madeAt: k.madeAt,
    groups: k.groups.map(g => ({ about: g.about ?? TOGETHER, reports: of(g.reports) })).filter(g => g.reports.length),
    left: of(k.left),
    unread: [...now.values()].filter(r => !placed.has(r.id)),
    why: !k.why ? null : k.why === 'refused' ? `The Supply desk couldn't sort them. ${AI_REFUSALS[k.refusal as AiRefusal] ?? ''}`.trim() : NOT_SORTED[k.why],
    read: k.readAt ? { at: k.readAt, by: reader?.name ?? 'Someone who left' } : null
  }
}

/** A sys-admin has read it: the one they were shown, or 409 when another has taken its place */
export async function readSorting(madeAt: string, userId: string): Promise<void> {
  const org = await platformOrg()
  const read = sql`jsonb_build_object('readAt', ${new Date().toISOString()}::text, 'readBy', ${userId}::text)`
  const [done] = await getAdminDB().update(platformSetting).set({ value: sql`${platformSetting.value} || ${read}`, updatedAt: sql`${platformSetting.updatedAt}` })
    .where(and(eq(platformSetting.key, keyOf(org.id)), sql`${platformSetting.value} ->> 'madeAt' = ${madeAt}`)).returning({ key: platformSetting.key })
  if (!done) throw createError({ statusCode: 409, statusMessage: 'The reports were sorted again meanwhile. Look at the new groups.' })
  await trace({ action: 'field_report.sorting_read', level: 'platform', userId })
}

/** Every night: a sorting nothing newer replaced goes, before any report's own words do */
export const dropOldSorting = async () => (await getAdminDB().delete(platformSetting).where(and(eq(platformSetting.key, keyOf((await platformOrg()).id)), lt(platformSetting.updatedAt, before(new Date(), SORT_DAYS.kept)))).returning({ key: platformSetting.key })).length
