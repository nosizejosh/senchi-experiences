import { and, eq, isNull } from 'drizzle-orm'
import { fieldCheckIn, fieldReport, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { endCalls, lastCall, startCall } from '../../../tripdays/server/utils/dutyCalls'
import { REPORT_KINDS, type ReportKind } from '../../shared/utils/fieldReports'

/**
 * Calling whoever is on duty about a scout's report, or a scout who isn't back
 * (#1108, D495, D496), by the roster and the calls of trip days (D475). A call
 * says who the scout is and when; never what was typed, which can name a
 * guest, nor where they went, which is deleted after some days while a call is
 * kept: both are on the page it opens.
 */
const first = (name: string | null) => (name ?? '').trim().split(/\s+/)[0]?.slice(0, 40) || 'a scout'
const clock = (d: Date) => d.toISOString().slice(11, 16)

// Functions, not constants: the calls name these two as their own file loads, and each file needs the other. A constant isn't there yet, and the built server doesn't start
export async function reportUnanswered(id: string): Promise<boolean> {
  return await getAdminDB().$count(fieldReport, and(eq(fieldReport.id, id), isNull(fieldReport.answeredAt), isNull(fieldReport.closedAt))) > 0
}
export async function scoutStillOut(id: string): Promise<boolean> {
  return await getAdminDB().$count(fieldCheckIn, and(eq(fieldCheckIn.id, id), isNull(fieldCheckIn.outAt))) > 0
}

/** Marked first: whoever is called may then read it, whatever kind it is */
export async function callAboutReport(id: string): Promise<string> {
  const db = getAdminDB()
  const [r] = await db.select({ kind: fieldReport.kind, createdAt: fieldReport.createdAt, scout: user.name }).from(fieldReport).leftJoin(user, eq(user.id, fieldReport.scoutId)).where(eq(fieldReport.id, id)).limit(1)
  if (!r || !await reportUnanswered(id)) return 'somebody has it'
  await db.update(fieldReport).set({ pagedAt: new Date() }).where(and(eq(fieldReport.id, id), isNull(fieldReport.pagedAt)))
  const c = await startCall({ kind: 'field_report', subject: `report:${id}`, bookingId: null, title: `${r.kind === 'safety' ? 'SAFETY report' : `Report about ${REPORT_KINDS[r.kind as ReportKind].label.toLowerCase()}`} from ${first(r.scout)}, a scout`, what: `It reached us at ${clock(r.createdAt)}. What happened is on its page.` })
  return c.started ? 'whoever is on duty is being called' : 'whoever is on duty is being called already'
}
export async function callAboutScout(id: string): Promise<string> {
  const [c] = await getAdminDB().select({ backBy: fieldCheckIn.backBy, scout: user.name }).from(fieldCheckIn).leftJoin(user, eq(user.id, fieldCheckIn.scoutId)).where(eq(fieldCheckIn.id, id)).limit(1)
  if (!c || !await scoutStillOut(id)) return 'they are back'
  const r = await startCall({ kind: 'check_out', subject: `checkin:${id}`, bookingId: null, title: `${first(c.scout)}, a scout, hasn't checked out`, what: `They said they would be back by ${clock(c.backBy)}. Their number and where they went are on the page.` })
  return r.started ? 'whoever is on duty is being called' : 'whoever is on duty is being called already'
}
/** The last call about it, if one was ever kept */
export const callOfReport = (id: string) => lastCall(`report:${id}`, 'field_report')
export const stopCallingAboutReport = (id: string) => endCalls(`report:${id}`, 'field_report')
export const stopCallingAboutScout = (id: string) => endCalls(`checkin:${id}`, 'check_out')
