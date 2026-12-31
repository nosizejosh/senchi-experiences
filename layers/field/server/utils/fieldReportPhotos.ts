import type { Buffer } from 'node:buffer'
import { and, eq, isNull, lt, or, isNotNull, sql } from 'drizzle-orm'
import { fieldCheckIn, fieldReport } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { destroyFieldPhoto, drawFieldPhoto, storeFieldPhoto } from '../../../files/server/utils/fieldPhoto'
import { FIELD_REPORT_RULES } from '../../shared/utils/fieldReportRules'
import { nextForReports } from './fieldReportJobs'
import { scoutRefusal, type ScoutMe } from './prospects'

/**
 * A report's photo (#1108), in the same private store as scouts' other photos
 * and drawn again as they are (D444), under the report's id; and what goes when
 * its time is up.
 */
const at = (organizationId: string, report: string, id: string) => ({ organizationId, prospectId: report, id })

/** Keeps it once. One is there already: nothing is left to do. Drawn and stored outside any lock */
export async function addReportPhoto(me: ScoutMe, report: string, id: string, read: () => Promise<Buffer>): Promise<void> {
  const db = getAdminDB()
  const mine = and(eq(fieldReport.id, report), eq(fieldReport.organizationId, me.orgId), eq(fieldReport.scoutId, me.userId))
  const [r] = await db.select({ photoId: fieldReport.photoId, clearedAt: fieldReport.clearedAt }).from(fieldReport).where(mine).limit(1)
  if (!r) throw scoutRefusal(404, 'We don\'t have that report.')
  if (r.photoId || r.clearedAt) return
  const place = at(me.orgId, report.toLowerCase(), id.toLowerCase())
  const drawn = await drawFieldPhoto(await read())
  // The server stopped half way, or another got there first: the copy goes in ten minutes unless the report has it by then
  await nextForReports({ do: 'drop-photo', organizationId: me.orgId, report: place.prospectId, photo: place.id }, new Date(Date.now() + 600_000), db)
  await storeFieldPhoto(place, drawn)
  const [kept] = await db.update(fieldReport).set({ photoId: place.id }).where(and(mine, isNull(fieldReport.photoId), isNull(fieldReport.clearedAt))).returning({ id: fieldReport.id })
  if (kept) await trace({ action: 'field_report.photo_added', level: 'platform', subject: { type: 'field_report', id: report }, userId: me.userId })
}

/** The job: a copy goes from the store unless its report still has it. Tried again until it is gone */
export async function dropReportPhoto(j: { organizationId: string, report: string, photo: string }): Promise<string> {
  if (await getAdminDB().$count(fieldReport, and(eq(fieldReport.id, j.report), eq(fieldReport.photoId, j.photo)))) return 'its report has it'
  if (!await destroyFieldPhoto(at(j.organizationId, j.report, j.photo))) throw new Error('a report\'s photo is still in the store')
  return 'gone'
}

/**
 * Every night: where scouts were, after days; what was typed and the photos,
 * months after a report was closed. Counted from when each reached us, so a
 * phone with a wrong clock keeps nothing longer. A scout still out keeps
 * theirs until they are back: somebody may be looking for them.
 */
export async function tidyFieldReports(): Promise<{ places: number, reports: number }> {
  const db = getAdminDB()
  const { locationDays, wordsMonths } = await rulesNow(FIELD_REPORT_RULES)
  const old = (c: typeof fieldReport.createdAt | typeof fieldCheckIn.createdAt) => lt(c, sql`now() - make_interval(days => ${locationDays})`)
  const pins = await db.update(fieldReport).set({ lat: null, lng: null }).where(and(old(fieldReport.createdAt), isNotNull(fieldReport.lat))).returning({ id: fieldReport.id })
  const days = await db.update(fieldCheckIn).set({ lat: null, lng: null, going: null, phone: null, outNote: sql`case when ${fieldCheckIn.outNote} is null then null else '' end` })
    .where(and(old(fieldCheckIn.createdAt), isNotNull(fieldCheckIn.outAt), or(isNotNull(fieldCheckIn.lat), isNotNull(fieldCheckIn.going), isNotNull(fieldCheckIn.phone)))).returning({ id: fieldCheckIn.id })
  const reports = await db.transaction(async (tx) => {
    const due = await tx.select({ id: fieldReport.id, org: fieldReport.organizationId, photo: fieldReport.photoId }).from(fieldReport)
      .where(and(lt(fieldReport.closedAt, sql`now() - make_interval(months => ${wordsMonths})`), isNull(fieldReport.clearedAt))).for('update')
    for (const r of due) {
      await tx.update(fieldReport).set({ note: null, closeNote: null, photoId: null, photoDue: false, clearedAt: new Date() }).where(eq(fieldReport.id, r.id))
      if (r.photo) await nextForReports({ do: 'drop-photo', organizationId: r.org, report: r.id, photo: r.photo }, null, tx)
    }
    return due.length
  })
  const places = pins.length + days.length
  if (places || reports) await trace({ action: 'field_report.tidied', level: 'platform', facts: { items: reports, gone: places } })
  return { places, reports }
}
