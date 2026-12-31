import { and, desc, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm'
import { fieldCheckIn } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { byOurClock, checkCheckIn, missedAt, type CheckInInput, type CheckInShown } from '../../shared/utils/checkIns'
import { FIELD_REPORT_RULES } from '../../shared/utils/fieldReportRules'
import { REPORT_LIMITS } from '../../shared/utils/fieldReports'
import { phoneTime } from '../../shared/utils/scouts'
import { callAboutScout, stopCallingAboutScout } from './fieldReportCalls'
import { nextForReports } from './fieldReportJobs'
import { scoutRefusal, type ScoutMe } from './prospects'

/**
 * A scout's days out (#1108, D496). In, with where and until when; out again;
 * and whoever is on duty called when they aren't. Every read and write a scout
 * makes is by organisation and scout. Places, numbers and words stay in the
 * table: events hold ids.
 */
export async function checkInOf(me: ScoutMe): Promise<{ open: CheckInShown | null, phone: string | null }> {
  const db = getAdminDB()
  const mine = and(eq(fieldCheckIn.organizationId, me.orgId), eq(fieldCheckIn.scoutId, me.userId))
  const [open] = await db.select().from(fieldCheckIn).where(and(mine, isNull(fieldCheckIn.outAt))).limit(1)
  const [last] = await db.select({ phone: fieldCheckIn.phone }).from(fieldCheckIn).where(and(mine, isNotNull(fieldCheckIn.phone))).orderBy(desc(fieldCheckIn.createdAt)).limit(1)
  return { open: open ? { id: open.id, going: open.going ?? '', at: open.inAt.toISOString(), backBy: open.backBy.toISOString() } : null, phone: last?.phone ?? null }
}

/** Checks in, once for each id the phone makes. One still open is ended by it: they are here, checking in again. One said before that and sent late (another phone, or a try that failed) ends nothing: it is kept as over */
export async function checkIn(me: ScoutMe, input: CheckInInput): Promise<void> {
  const db = getAdminDB()
  const known = async () => (await db.select({ scoutId: fieldCheckIn.scoutId }).from(fieldCheckIn).where(eq(fieldCheckIn.id, input.id)).limit(1))[0]
  const rules = await rulesNow(FIELD_REPORT_RULES)
  const before = await known()
  if (before) {
    if (before.scoutId !== me.userId) throw scoutRefusal(409, 'That didn\'t save. Check in again.', { reason: 'id' })
    return
  }
  if (rules.open !== 'on') throw scoutRefusal(409, 'Check-ins are off now. Tell whoever invited you where you are going.', { reason: 'off' })
  const checked = checkCheckIn(input)
  if ('problem' in checked) throw scoutRefusal(422, checked.problem, { reason: 'check' })
  const { going, phone, where } = checked.fields
  const ended = await db.transaction(async (tx) => {
    // One at a time for a scout: the same one sent twice at once, and the one still open
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`field_check_in:${me.userId}`}))`)
    if (await tx.$count(fieldCheckIn, eq(fieldCheckIn.id, input.id))) return []
    const now = new Date()
    const { inAt, backBy } = byOurClock(input, now)
    const open = and(eq(fieldCheckIn.organizationId, me.orgId), eq(fieldCheckIn.scoutId, me.userId), isNull(fieldCheckIn.outAt))
    const old = await tx.$count(fieldCheckIn, and(open, gt(fieldCheckIn.inAt, inAt))) > 0
    const again = old ? [] : await tx.update(fieldCheckIn).set({ outAt: now, outHow: 'again' }).where(open).returning({ id: fieldCheckIn.id })
    await tx.insert(fieldCheckIn).values({ id: input.id, organizationId: me.orgId, scoutId: me.userId, going, phone, lat: where?.lat, lng: where?.lng, inAt, backBy, ...(old ? { outAt: now, outHow: 'again' as const } : {}), createdAt: now })
    for (const c of again) await trace({ action: 'check_in.ended', level: 'platform', subject: { type: 'field_check_in', id: c.id }, userId: me.userId, facts: { how: 'new' } }, tx)
    await trace({ action: 'check_in.started', level: 'platform', subject: { type: 'field_check_in', id: input.id }, userId: me.userId }, tx)
    if (old) await trace({ action: 'check_in.ended', level: 'platform', subject: { type: 'field_check_in', id: input.id }, userId: me.userId, facts: { how: 'new' } }, tx)
    else await nextForReports({ do: 'missed', checkIn: input.id }, missedAt(backBy, now, rules.graceMinutes), tx)
    return again
  })
  for (const c of ended) await stopCallingAboutScout(c.id)
}

/** Checks out, whatever the switch says: somebody who went out under it can always say they are back */
export async function checkOut(me: ScoutMe, id: string, at: string | undefined): Promise<void> {
  await getAdminDB().transaction(async (tx) => {
    const [c] = await tx.select().from(fieldCheckIn).where(and(eq(fieldCheckIn.id, id), eq(fieldCheckIn.organizationId, me.orgId), eq(fieldCheckIn.scoutId, me.userId))).for('update').limit(1)
    if (!c) throw scoutRefusal(404, 'We don\'t have that check-in.')
    if (c.outAt) return
    await tx.update(fieldCheckIn).set({ outAt: phoneTime(at) ?? new Date(), outHow: 'scout' }).where(eq(fieldCheckIn.id, id))
    await trace({ action: 'check_in.ended', level: 'platform', subject: { type: 'field_check_in', id }, userId: me.userId, facts: { how: 'scout', late: !!c.missedAt } }, tx)
  })
  await stopCallingAboutScout(id)
}

/** The job, some minutes after they said they would be back */
export async function scoutMissed(id: string, now = new Date()): Promise<string> {
  const db = getAdminDB()
  const [c] = await db.update(fieldCheckIn).set({ missedAt: sql`coalesce(${fieldCheckIn.missedAt}, ${now.toISOString()}::timestamptz)` }).where(and(eq(fieldCheckIn.id, id), isNull(fieldCheckIn.outAt))).returning({ missedAt: fieldCheckIn.missedAt })
  if (!c) return 'they are back'
  if (c.missedAt?.getTime() === now.getTime()) await trace({ action: 'check_in.missed', level: 'platform', subject: { type: 'field_check_in', id } })
  return callAboutScout(id)
}

/** Somebody reached them: said by whoever is on duty, with how they know */
export async function scoutIsSafe(id: string, words: string, by: string): Promise<void> {
  const note = words.trim()
  if (note.length < REPORT_LIMITS.close || note.length > REPORT_LIMITS.note) throw createError({ statusCode: 422, statusMessage: 'Say how you know they are safe.' })
  await getAdminDB().transaction(async (tx) => {
    const [c] = await tx.select().from(fieldCheckIn).where(eq(fieldCheckIn.id, id)).for('update').limit(1)
    if (!c) throw createError({ statusCode: 404, statusMessage: 'Not found' })
    if (c.outAt) return
    await tx.update(fieldCheckIn).set({ outAt: new Date(), outHow: 'desk', outBy: by, outNote: note }).where(eq(fieldCheckIn.id, id))
    await trace({ action: 'check_in.ended', level: 'platform', subject: { type: 'field_check_in', id }, userId: by, facts: { how: 'staff', late: !!c.missedAt } }, tx)
  })
  await stopCallingAboutScout(id)
}
