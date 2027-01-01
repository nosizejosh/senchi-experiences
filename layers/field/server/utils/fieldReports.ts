import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, or, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { fieldCheckIn, fieldReport, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { attentionRecipients } from '../../../booking/server/utils/attention'
import { oneEmail } from '../../../booking/server/utils/sendOnce'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { withoutContacts } from '../../../activity/shared/utils/activity'
import { createIssue } from '../../../testlab/server/utils/github'
import { runbookNow } from '../../../tripdays/server/utils/runbookStore'
import type { DeskCheckIn } from '../../shared/utils/checkIns'
import type { SortShown } from '../../shared/utils/fieldReportGroups'
import { FIELD_REPORT_RULES, REPORT_DUTY } from '../../shared/utils/fieldReportRules'
import { answerMinutes, checkReport, closeProblem, REPORT_KINDS, REPORT_LIMITS, reportIssue, type DeskReport, type FieldHome, type FieldReportInput, type ReportKind, type ReportUrgency, type ScoutReportView } from '../../shared/utils/fieldReports'
import { phoneTime } from '../../shared/utils/scouts'
import { checkInOf } from './checkIns'
import { callAboutReport, callOfReport, stopCallingAboutReport } from './fieldReportCalls'
import { dutyKinds, ownerEmail, ownerOfKind } from './fieldReportOwnersNow'
import { nextForReports } from './fieldReportJobs'
import { sortedWeek, sortingOn } from './fieldReportWeek'
import { platformOrg } from './scoutAccess'
import { scoutRefusal, type ScoutMe } from './prospects'

/**
 * What scouts report from the field (#1108, D495): kept once for each id the
 * phone makes, sent by kind to whoever has it, answered against a clock and
 * closed. What was typed, the photo and the place stay in the table: events
 * and messages say the kind and the time.
 */
const refuse = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })
/** On the scout's phone this long after they are closed, and on the desk */
const SHOWN = { phoneDays: 7, deskDays: 30, desk: 200 } as const
const daysAgo = (n: number) => sql`now() - make_interval(days => ${n})`

export const fieldReportsOn = async () => (await rulesNow(FIELD_REPORT_RULES)).open === 'on'

// ---------------------------------------------------------------- the scout's

/** All the phone needs so this works with no signal. Off, it says so, and still has what is open */
export async function fieldHome(me: ScoutMe): Promise<FieldHome> {
  const [rules, { content }, { open, phone }, rows] = await Promise.all([
    rulesNow(FIELD_REPORT_RULES), runbookNow('emergency'), checkInOf(me),
    getAdminDB().select({ id: fieldReport.id, kind: fieldReport.kind, urgency: fieldReport.urgency, at: fieldReport.saidAt, answeredAt: fieldReport.answeredAt, closedAt: fieldReport.closedAt }).from(fieldReport)
      .where(and(eq(fieldReport.organizationId, me.orgId), eq(fieldReport.scoutId, me.userId), or(isNull(fieldReport.closedAt), gte(fieldReport.closedAt, daysAgo(SHOWN.phoneDays))))).orderBy(desc(fieldReport.createdAt)).limit(20)
  ])
  return {
    on: rules.open === 'on', emergency: content.numbers.map(n => ({ name: n.name, number: n.number })), backBy: rules.backBy, graceMinutes: rules.graceMinutes, locationDays: rules.locationDays, phone, checkIn: open,
    reports: rows.map((r): ScoutReportView => ({ id: r.id, kind: r.kind as ReportKind, urgency: r.urgency as ReportUrgency, at: r.at.toISOString(), state: r.closedAt ? 'closed' : r.answeredAt ? 'answered' : 'sent' }))
  }
}

export async function sendReport(me: ScoutMe, input: FieldReportInput): Promise<void> {
  const rules = await rulesNow(FIELD_REPORT_RULES)
  const checked = checkReport(input)
  await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`field_report:${me.userId}`}))`)
    const [sent] = await tx.select({ scoutId: fieldReport.scoutId }).from(fieldReport).where(eq(fieldReport.id, input.id)).limit(1)
    if (sent) {
      if (sent.scoutId !== me.userId) throw scoutRefusal(409, 'That didn\'t save. Report it again.', { reason: 'id' })
      return
    }
    if (rules.open !== 'on') throw scoutRefusal(409, 'Reports are off now, so nobody has seen this. Tell whoever invited you.', { reason: 'off' })
    if ('problem' in checked) throw scoutRefusal(422, checked.problem, { reason: 'check' })
    const { kind, urgency, note, where } = checked.fields
    const now = new Date()
    // Safety is never refused for the day's most, nor counted in it
    if (kind !== 'safety' && await tx.$count(fieldReport, and(eq(fieldReport.scoutId, me.userId), ne(fieldReport.kind, 'safety'), gte(fieldReport.createdAt, new Date(now.toISOString().slice(0, 10))))) >= rules.aDay) throw scoutRefusal(429, `That's ${rules.aDay} reports today, the most for one day. The rest go tomorrow.`, { reason: 'day' })
    const dueAt = new Date(now.getTime() + answerMinutes(kind, urgency, rules) * 60_000)
    await tx.insert(fieldReport).values({ id: input.id, organizationId: me.orgId, scoutId: me.userId, kind, urgency, note, lat: where?.lat, lng: where?.lng, photoDue: input.photo, saidAt: phoneTime(input.at, now) ?? now, dueAt, createdAt: now })
    await trace({ action: 'field_report.sent', level: 'platform', subject: { type: 'field_report', id: input.id }, userId: me.userId, facts: { kind, urgency } }, tx)
    // Kept or lost with the report: a server that stops here still calls somebody when it is back
    await nextForReports({ do: 'tell', report: input.id }, null, tx)
    await nextForReports({ do: 'late', report: input.id }, dueAt, tx)
  })
}

// ---------------------------------------------------------------- who hears of it

const oneRow = async (id: string) => (await getAdminDB().select().from(fieldReport).where(eq(fieldReport.id, id)).limit(1))[0] ?? null
/** By its kind and its time alone: what was typed can name a guest */
async function emailAbout(r: typeof fieldReport.$inferSelect, to: string[], late: boolean) {
  const s = receiptSettings()
  const about = REPORT_KINDS[r.kind as ReportKind].label.toLowerCase()
  const by = `${r.dueAt.toISOString().slice(8, 10)}/${r.dueAt.toISOString().slice(5, 7)}, ${r.dueAt.toISOString().slice(11, 16)}`
  const got = await oneEmail(s, to, {
    subject: late ? `Late: a scout's report about ${about}` : `A scout reported something about ${about}`,
    text: `${late ? `Nobody has answered it. It was due by ${by}, Ghana time.` : `Please answer it by ${by}, Ghana time.`}\n\nRead it and say you have it: ${s.base}/admin/82brands/trip-days/field?report=${r.id}\n`
  }, `field-report-${late ? 'late' : 'new'}-${r.id}`)()
  if (got.startsWith('failed')) throw new Error('the email was refused: tried again')
  return got
}

/** As it arrives: a safety report, and what is urgent for whoever is on duty, is a call; the rest is an email to whoever has the kind */
export async function tellOfReport(id: string): Promise<string> {
  const r = await oneRow(id)
  if (!r || r.answeredAt || r.closedAt) return 'somebody has it'
  const kind = r.kind as ReportKind
  if (kind === 'safety' || (r.urgency === 'now' && await ownerOfKind(kind) === REPORT_DUTY)) return callAboutReport(id)
  const to = await ownerEmail(kind)
  return `email ${await emailAbout(r, to ? [to] : [], false)}`
}

/** Its time is up and nobody has it. One duty was called about is still being called, and ends with the team told (D475) */
export async function reportIsLate(id: string): Promise<string> {
  const r = await oneRow(id)
  if (!r || r.answeredAt || r.closedAt) return 'somebody has it'
  await trace({ action: 'field_report.late', level: 'platform', subject: { type: 'field_report', id }, facts: { kind: r.kind, urgency: r.urgency } })
  if (r.pagedAt) {
    // A server that stopped half way: the call was never kept, or somebody took it and the report didn't hear
    const call = await callOfReport(id)
    if (!call) return callAboutReport(id)
    if (call.takenBy) await answerReport(id, call.takenBy)
    return call.takenBy ? 'somebody took the call' : 'duty was called'
  }
  if (r.urgency === 'now') return callAboutReport(id)
  const owner = await ownerEmail(r.kind as ReportKind)
  return `email ${await emailAbout(r, [...new Set([...(owner ? [owner] : []), ...attentionRecipients()].map(e => e.toLowerCase()))], true)}`
}

// ---------------------------------------------------------------- the desk

type Who = { id: string, role?: string | null }
/** What somebody may read: a sys-admin all of it; whoever is on duty what comes to duty, and what they were called about */
async function mayRead(who: Who): Promise<SQL | undefined> {
  const { id: org } = await platformOrg()
  const ours = eq(fieldReport.organizationId, org)
  return isSystemAdmin(who.role) ? ours : and(ours, or(inArray(fieldReport.kind, await dutyKinds()), sql`${fieldReport.pagedAt} is not null`))
}
async function theirs(id: string, who: Who) {
  const [r] = await getAdminDB().select().from(fieldReport).where(and(eq(fieldReport.id, id), await mayRead(who))).limit(1)
  if (!r) throw refuse(404, 'Not found')
  return r
}

export interface FieldDesk { on: boolean, sysAdmin: boolean, out: DeskCheckIn[], reports: DeskReport[], week: Partial<Record<ReportKind, number>>, locationDays: number, /** The Supply desk's groups (#1328), for sys-admins: they hold kinds whoever is on duty may not read */ sorted: { on: boolean, last: SortShown | null } | null }
/** Who is out, what is open, and what was closed lately */
export async function fieldDesk(who: Who): Promise<FieldDesk> {
  const db = getAdminDB()
  const { id: org } = await platformOrg()
  const [may, rules] = [await mayRead(who), await rulesNow(FIELD_REPORT_RULES)]
  const [answerer, closer] = [alias(user, 'answerer'), alias(user, 'closer')]
  const lastPhone = sql<string | null>`(select c.phone from field_check_in c where c.scout_id = "field_report"."scout_id" and c.phone is not null order by c.created_at desc limit 1)`
  const rows = await db.select({ r: fieldReport, scout: user.name, email: user.email, ring: lastPhone, answeredBy: answerer.name, closedBy: closer.name }).from(fieldReport)
    .leftJoin(user, eq(user.id, fieldReport.scoutId)).leftJoin(answerer, eq(answerer.id, fieldReport.answeredBy)).leftJoin(closer, eq(closer.id, fieldReport.closedBy))
    .where(and(may, or(isNull(fieldReport.closedAt), gte(fieldReport.closedAt, daysAgo(SHOWN.deskDays)))))
    // Open first, those nobody has before the rest, by when they are due
    .orderBy(sql`${fieldReport.closedAt} is not null, ${fieldReport.answeredAt} is not null, ${fieldReport.kind} <> 'safety'`, asc(fieldReport.dueAt)).limit(SHOWN.desk)
  const out = await db.select({ c: fieldCheckIn, scout: user.name, email: user.email }).from(fieldCheckIn).leftJoin(user, eq(user.id, fieldCheckIn.scoutId)).where(and(eq(fieldCheckIn.organizationId, org), isNull(fieldCheckIn.outAt))).orderBy(asc(fieldCheckIn.backBy))
  const week = await db.select({ kind: fieldReport.kind, n: sql<number>`count(*)::int` }).from(fieldReport).where(and(may, gte(fieldReport.createdAt, daysAgo(7)))).groupBy(fieldReport.kind)
  const pin = (x: { lat: number | null, lng: number | null }) => x.lat != null && x.lng != null ? { lat: x.lat, lng: x.lng } : null
  const at = (d: Date | null) => d?.toISOString() ?? null
  return {
    on: rules.open === 'on', sysAdmin: isSystemAdmin(who.role), locationDays: rules.locationDays,
    out: out.map(({ c, scout, email }) => ({ id: c.id, scout: scout ?? 'Someone who left', phone: c.phone, email, going: c.going, where: pin(c), at: c.inAt.toISOString(), backBy: c.backBy.toISOString(), missed: !!c.missedAt })),
    reports: rows.map(({ r, scout, email, ring, answeredBy, closedBy }): DeskReport => ({
      id: r.id, kind: r.kind as ReportKind, urgency: r.urgency as ReportUrgency, note: r.note, photo: r.photoId ? 'here' : r.photoDue ? 'coming' : null, scout: scout ?? 'Someone who left', ring, email, where: pin(r),
      at: r.saidAt.toISOString(), arrivedAt: r.createdAt.toISOString(), dueAt: r.dueAt.toISOString(), answeredAt: at(r.answeredAt), answeredBy: r.answeredAt ? answeredBy ?? 'Someone who left' : null,
      closedAt: at(r.closedAt), closedBy: r.closedAt ? closedBy ?? 'Someone who left' : null, closeNote: r.closeNote, issue: r.issueNumber, cleared: !!r.clearedAt
    })),
    week: Object.fromEntries(week.map(w => [w.kind, w.n])),
    sorted: isSystemAdmin(who.role) ? { on: await sortingOn(), last: await sortedWeek() } : null
  }
}

/** I've got it, on its page or by taking the call. The first to say so has it, and nobody else is called */
export async function answerReport(id: string, by: string): Promise<void> {
  await getAdminDB().transaction(async (tx) => {
    const [r] = await tx.select().from(fieldReport).where(eq(fieldReport.id, id)).for('update').limit(1)
    if (!r || r.answeredAt) return
    const now = new Date()
    await tx.update(fieldReport).set({ answeredAt: now, answeredBy: by }).where(eq(fieldReport.id, id))
    await trace({ action: 'field_report.answered', level: 'platform', subject: { type: 'field_report', id }, userId: by, facts: { kind: r.kind, minutes: Math.floor((now.getTime() - r.createdAt.getTime()) / 60_000), late: now > r.dueAt } }, tx)
  })
  await stopCallingAboutReport(id)
}
export async function takeReport(id: string, who: Who) {
  await theirs(id, who)
  await answerReport(id, who.id)
  const [r] = await getAdminDB().select({ by: fieldReport.answeredBy, name: user.name }).from(fieldReport).leftJoin(user, eq(user.id, fieldReport.answeredBy)).where(eq(fieldReport.id, id)).limit(1)
  return { mine: r?.by === who.id, by: r?.name ?? 'Someone' }
}

export async function closeReport(id: string, words: string, who: Who): Promise<void> {
  const r = await theirs(id, who)
  const note = words.trim()
  const problem = closeProblem(r.kind as ReportKind, note)
  if (problem) throw refuse(422, problem)
  await answerReport(id, who.id)
  await getAdminDB().transaction(async (tx) => {
    const [done] = await tx.update(fieldReport).set({ closedAt: new Date(), closedBy: who.id, closeNote: note || null }).where(and(eq(fieldReport.id, id), isNull(fieldReport.closedAt))).returning({ kind: fieldReport.kind })
    if (!done) throw refuse(409, 'Somebody closed it already.')
    await trace({ action: 'field_report.closed', level: 'platform', subject: { type: 'field_report', id }, userId: who.id, facts: { kind: done.kind } }, tx)
  })
}

/** An issue on GitHub from a problem with the site, in the words a sys-admin read and pressed for (D64). Two presses open one */
export async function openReportIssue(id: string, input: { title: string, words: string }, who: Who): Promise<{ number: number }> {
  const r = await theirs(id, who)
  if (r.kind !== 'site') throw refuse(422, 'Only a problem with our site or app becomes an issue.')
  if (r.issueNumber) return { number: r.issueNumber }
  // The repository is read by more people than this page: a number or an address never goes there
  const [title, words] = [withoutContacts(input.title).replace(/\s+/g, ' ').trim(), withoutContacts(input.words).trim()]
  if (title.length < 5 || title.length > REPORT_LIMITS.title || words.length < 5 || words.length > REPORT_LIMITS.note) throw refuse(422, `Give it a title of up to ${REPORT_LIMITS.title} characters and say what was seen.`)
  const db = getAdminDB()
  const [mine] = await db.update(fieldReport).set({ issueAskedAt: new Date() }).where(and(eq(fieldReport.id, id), isNull(fieldReport.issueNumber), or(isNull(fieldReport.issueAskedAt), lt(fieldReport.issueAskedAt, sql`now() - make_interval(mins => 2)`)))).returning({ id: fieldReport.id })
  if (!mine) throw refuse(409, 'It is being opened already. Look again in a moment.')
  const base = (process.env.NUXT_APP_URL || '').replace(/\/$/, '')
  const issue = reportIssue({ title, words, photo: !!r.photoId, reportUrl: `${base}/admin/82brands/trip-days/field?report=${id}` })
  const opened = await createIssue(issue.title, issue.body, issue.labels).catch(async (e: { statusCode?: number }) => {
    // No answer is not a no: it may be open there, so it isn't asked for again at once
    if (!e.statusCode) throw refuse(502, 'GitHub didn\'t answer, so the issue may be open already. Look there before you try again.')
    await db.update(fieldReport).set({ issueAskedAt: null }).where(eq(fieldReport.id, id))
    throw e
  })
  await db.update(fieldReport).set({ issueNumber: opened.number }).where(eq(fieldReport.id, id))
  await trace({ action: 'field_report.issue_opened', level: 'platform', subject: { type: 'field_report', id }, userId: who.id, facts: { issueNumber: opened.number } })
  await answerReport(id, who.id)
  return { number: opened.number }
}

export const readableReport = theirs
