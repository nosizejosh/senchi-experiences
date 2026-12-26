import { and, asc, desc, eq, isNotNull, isNull } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { aroundMessage, aroundPerson, aroundReport, booking, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { resendInstance } from '~~/server/utils/drivers'
import { alertTeam } from '~~/server/utils/teamAlert'
import { usePgBoss } from '~~/server/plugins/pgboss'
import { attentionRecipients } from '../../../booking/server/utils/attention'
import { brandSubject, siteBrand } from '../../../themes/shared/utils/siteBrand'
import { REPORT_REASONS, type LeftOut, type ReportReason } from '../../shared/utils/aroundChat'
import { refuse } from './aroundPeople'

/**
 * The queue of reports 82Brands' admins read (#982, D409): System → People
 * around. Admins hear of each the way they hear of money that needs
 * attention: an email to the attention addresses, and WhatsApp or a text to
 * the team's phones. It says why, and never who.
 */
export const AROUND_REPORTS_QUEUE = 'around.reports'
const PAGE = '82brands/system/people-around'

/** Has the job look now; the one every ten minutes finds any this misses. Never throws: the report is on record */
export async function tellReports(): Promise<void> {
  try {
    await (await usePgBoss()).send(AROUND_REPORTS_QUEUE, {})
  }
  catch {
    console.error('[around] a report waits for the next run to tell the team')
  }
}

/** Tells the team of each report nobody has been told of. A refused email throws, and the next run tries again */
export async function sendReportAlerts(): Promise<number> {
  const db = getAdminDB()
  const waiting = await db.select({ id: aroundReport.id, reason: aroundReport.reason }).from(aroundReport).where(and(isNull(aroundReport.outcome), isNull(aroundReport.notifiedAt))).orderBy(asc(aroundReport.createdAt)).limit(20)
  if (!waiting.length) return 0
  const config = useRuntimeConfig()
  const base = String(config.public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/$/, '')
  const from = String(config.public.appNotifyEmail || process.env.NUXT_APP_NOTIFY_EMAIL || '')
  const to = attentionRecipients()
  for (const r of waiting) {
    const title = 'A guest reported a chat in People around'
    const what = `They say: "${REPORT_REASONS[r.reason as ReportReason] ?? r.reason}".`
    await alertTeam({ key: `around:${r.id}`, title, what, path: PAGE, base })
    let via: 'email' | 'none' = 'none'
    if (to.length && from) {
      const res = await resendInstance.emails.send({ from: `${siteBrand().name} <${from}>`, to, subject: brandSubject(title), text: `${title}.\n${what}\n\nWhoever it is about is hidden from everyone until one of you has read the chat.\n\nRead it: ${base}/admin/${PAGE}` }, { idempotencyKey: `around-report-${r.id}` })
      if (!res.error) via = 'email'
      else if ((res.error as { name?: string }).name !== 'missing_api_key') throw new Error(`Email refused: ${String(res.error.message).slice(0, 200)}`)
    }
    await db.update(aroundReport).set({ notifiedAt: new Date(), notifiedVia: via }).where(eq(aroundReport.id, r.id))
  }
  return waiting.length
}

const about = alias(aroundPerson, 'about')
const by = alias(aroundPerson, 'by_person')
const aboutTrip = alias(booking, 'about_trip')
const byTrip = alias(booking, 'by_trip')
const ROW = {
  id: aroundReport.id, reason: aroundReport.reason, at: aroundReport.createdAt, openedAt: aroundReport.openedAt, outcome: aroundReport.outcome, note: aroundReport.note, decidedAt: aroundReport.decidedAt, decidedBy: user.name,
  askId: aroundReport.askId, messageId: aroundReport.messageId, aboutKeys: aroundReport.aboutKeys, hides: aroundReport.hides, aboutId: about.id, aboutName: about.firstName, aboutCode: aboutTrip.code, byName: by.firstName, byCode: byTrip.code
}
const rows = () => getAdminDB().select(ROW).from(aroundReport)
  .innerJoin(about, eq(about.id, aroundReport.aboutPersonId)).innerJoin(aboutTrip, eq(aboutTrip.id, about.bookingId))
  .innerJoin(by, eq(by.id, aroundReport.byPersonId)).innerJoin(byTrip, eq(byTrip.id, by.bookingId))
  .leftJoin(user, eq(user.id, aroundReport.decidedBy)).$dynamic()
type Row = Awaited<ReturnType<typeof rows>>[number]

export interface ReportCard { id: string, reason: string, at: string, opened: boolean, outcome: 'back' | 'off' | null, note: string | null, decidedAt: string | null, decidedBy: string | null, about: { firstName: string, code: string }, by: { firstName: string, code: string }, /** The chat is still kept */ chat: boolean }
const cardOf = (r: Row): ReportCard => ({ id: r.id, reason: REPORT_REASONS[r.reason as ReportReason] ?? r.reason, at: r.at.toISOString(), opened: !!r.openedAt, outcome: r.outcome as 'back' | 'off' | null, note: r.note, decidedAt: r.decidedAt?.toISOString() ?? null, decidedBy: r.decidedBy, about: { firstName: r.aboutName, code: r.aboutCode }, by: { firstName: r.byName, code: r.byCode }, chat: !!r.askId })

/** Those waiting, oldest first, then the newest hundred that were read */
export async function reportList(): Promise<{ waiting: ReportCard[], read: ReportCard[] }> {
  const waiting = await rows().where(isNull(aroundReport.outcome)).orderBy(asc(aroundReport.createdAt)).limit(200)
  const read = await rows().where(isNotNull(aroundReport.outcome)).orderBy(desc(aroundReport.decidedAt)).limit(100)
  return { waiting: waiting.map(cardOf), read: read.map(cardOf) }
}

export interface ReportChat extends ReportCard { /** Other reports about the same person, on any trip of theirs */ others: number, /** Out of sight now, by this report or another */ hidden: boolean, /** False: this one hides nobody, as the last by the same guest came to nothing */ hides: boolean, messages: Array<{ id: string, from: 'about' | 'by', text: string, left: LeftOut[], at: string, reported: boolean }> }
/** One report with its chat. Every opening is in the audit log, by id */
export async function openReport(id: string, adminId: string, o: { /** Just settled by the one reading it: not another reading */ quiet?: boolean } = {}): Promise<ReportChat> {
  const db = getAdminDB()
  const [r] = await rows().where(eq(aroundReport.id, id)).limit(1)
  if (!r) throw refuse(404, 'Not found')
  if (!o.quiet) await logAuditEvent({ userId: adminId, category: 'platform', action: 'around.report_read', targetType: 'around_report', targetId: id, status: 'success' })
  const messages = r.askId ? await db.select().from(aroundMessage).where(eq(aroundMessage.askId, r.askId)).orderBy(asc(aroundMessage.createdAt), asc(aroundMessage.id)).limit(2000) : []
  const same = (await db.select({ keys: aroundReport.aboutKeys, outcome: aroundReport.outcome, hides: aroundReport.hides, id: aroundReport.id }).from(aroundReport)).filter(x => x.id === id || x.keys.some(k => r.aboutKeys.includes(k)))
  if (!r.openedAt) await db.update(aroundReport).set({ openedAt: new Date() }).where(and(eq(aroundReport.id, id), isNull(aroundReport.openedAt)))
  return { ...cardOf(r), opened: true, others: same.length - 1, hidden: same.some(x => x.outcome === 'off' || (!x.outcome && x.hides)), hides: r.hides, messages: messages.map(m => ({ id: m.id, from: m.personId === r.aboutId ? 'about' as const : 'by' as const, text: m.body, left: m.leftOut, at: m.createdAt.toISOString(), reported: m.id === r.messageId })) }
}

/**
 * What becomes of whoever was reported: `back`, seen by others again (never
 * by whoever reported them, who has blocked them), or `off`, kept off by the
 * number or email they booked with. Only once the chat has been opened. `off`
 * can be put right later; `back` can't be turned against them without a new
 * report.
 */
export async function decideReport(id: string, adminId: string, d: { outcome: 'back' | 'off', note: string }): Promise<void> {
  const db = getAdminDB()
  const note = d.note.trim()
  if (note.length < 3) throw refuse(422, 'Say why, in a few words.')
  const done = await db.transaction(async (tx) => {
    const [r] = await tx.select().from(aroundReport).where(eq(aroundReport.id, id)).for('update')
    if (!r) throw refuse(404, 'Not found')
    if (!r.openedAt) throw refuse(409, 'Read the chat first.')
    if (r.outcome && !(r.outcome === 'off' && d.outcome === 'back')) throw refuse(409, 'Someone has settled this one already. Reload the page.')
    await tx.update(aroundReport).set({ outcome: d.outcome, note: note.slice(0, 500), decidedAt: new Date(), decidedBy: adminId }).where(eq(aroundReport.id, id))
    return { before: r.outcome }
  })
  await logAuditEvent({ userId: adminId, category: 'platform', action: 'around.report_settled', targetType: 'around_report', targetId: id, status: 'success', details: JSON.stringify({ outcome: d.outcome, ...(done.before ? { before: done.before } : {}) }) })
}
