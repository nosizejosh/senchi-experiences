import { and, asc, eq, isNull, notInArray, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { activityEvent, auditLog, bookingNote, eventWords, member, organization, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { activityKind, type ActivityActorKind, type ActivityKind, type ActivityOutcome } from '../../shared/utils/activity'
import { safeDetails } from '../../../booking/shared/utils/staff'
import { activityWho, withoutTwice, type TimelineEntry } from '../../shared/utils/activityWords'

/**
 * A booking's history from the event log (#990, D402), oldest first: its
 * events, with the words staff typed beside each (#1037, D427); what the old
 * log kept from before this one began, as it was; and staff's own notes.
 * The caller has checked the booking is this host's.
 */
/** More than any booking has had; the newest are kept */
const MOST_ENTRIES = 500
/** Kept under a payment, for 82Brands alone (`activityPlatformOnly()`) */
const PLATFORM_ROWS = ['payment.notice_mismatch', 'split.settled', 'split.unclear']

export async function bookingTimeline(b: { id: string, code: string, organizationId: string }): Promise<TimelineEntry[]> {
  const db = getAdminDB()
  const actedFor = alias(organization, 'acted_for')
  const inHost = sql<boolean>`exists (select 1 from ${member} m where m.user_id = ${activityEvent.actorUserId} and m.organization_id = ${b.organizationId}::uuid)`
  const [events, before, notes] = await Promise.all([
    db.select({
      at: activityEvent.at, kind: activityEvent.kind, action: activityEvent.action, outcome: activityEvent.outcome, facts: activityEvent.facts, change: activityEvent.change,
      actorKind: activityEvent.actorKind, name: user.name, role: user.role, inHost, partner: actedFor.name,
      paymentReference: activityEvent.paymentReference, requestId: activityEvent.requestId, jobRunId: activityEvent.jobRunId, job: activityEvent.actorRef, noticeId: activityEvent.webhookEventId,
      about: eventWords.about, reason: eventWords.reason, error: eventWords.error, details: auditLog.details
    }).from(activityEvent)
      .leftJoin(user, eq(user.id, activityEvent.actorUserId))
      .leftJoin(actedFor, eq(actedFor.id, activityEvent.actorOrganizationId))
      .leftJoin(eventWords, eq(eventWords.eventId, activityEvent.id))
      .leftJoin(auditLog, eq(auditLog.id, activityEvent.auditId))
      .where(and(eq(activityEvent.bookingId, b.id), eq(activityEvent.organizationId, b.organizationId), eq(activityEvent.level, 'tenant')))
      .orderBy(sql`${activityEvent.at} desc`, sql`${activityEvent.id} desc`).limit(MOST_ENTRIES),
    db.select({ at: auditLog.createdAt, category: auditLog.category, action: auditLog.action, status: auditLog.status, details: auditLog.details, by: user.name })
      .from(auditLog).leftJoin(user, sql`${user.id} = ${auditLog.userId}`)
      .leftJoin(activityEvent, eq(activityEvent.auditId, auditLog.id))
      // A message was kept under the booking's id and a refund asked for under its payment, and neither showed here until now (#995)
      .where(and(isNull(activityEvent.id), or(
        and(eq(auditLog.targetType, 'booking'), or(eq(auditLog.targetId, b.code), eq(auditLog.targetId, b.id))),
        and(eq(auditLog.targetType, 'payment'), notInArray(auditLog.action, PLATFORM_ROWS), sql`${auditLog.targetId} in (select p.reference from payment p where p.booking_id = ${b.id}::uuid)`)
      )))
      .orderBy(sql`${auditLog.createdAt} desc`, sql`${auditLog.id} desc`).limit(MOST_ENTRIES),
    db.select({ at: bookingNote.createdAt, body: bookingNote.body, by: user.name }).from(bookingNote).leftJoin(user, eq(user.id, bookingNote.authorId))
      .where(eq(bookingNote.bookingId, b.id)).orderBy(asc(bookingNote.createdAt)).limit(MOST_ENTRIES)
  ])
  const platform = events.some(e => e.actorKind === 'user' && !e.inHost)
    ? (await db.select({ name: organization.name }).from(organization).where(eq(organization.isPlatform, true)).limit(1))[0]?.name ?? null
    : null
  return withoutTwice([
    ...events.reverse().map((e): TimelineEntry => ({
      at: e.at.toISOString(),
      kind: e.kind as ActivityKind,
      action: e.action,
      outcome: e.outcome as ActivityOutcome,
      by: activityWho({ kind: e.actorKind as ActivityActorKind, name: e.name, ours: e.inHost, role: e.role, partner: e.partner, platform }),
      // What the event itself holds, and the words beside it. An event from before #1037 has them in the old log's row
      details: { ...safeDetails(e.details), ...(e.about ? { about: e.about } : {}), ...(e.reason ? { reason: e.reason } : {}), ...(e.error ? { error: e.error } : {}), ...e.facts },
      change: e.change,
      note: null,
      keys: { payment: e.paymentReference, notice: e.noticeId, job: e.actorKind === 'job' ? e.job : null, run: e.jobRunId, request: e.requestId }
    })),
    ...before.reverse().map((h): TimelineEntry => ({
      at: h.at.toISOString(), kind: h.category === 'messages' ? 'message' : activityKind(h.action), action: h.action, outcome: h.status as ActivityOutcome, by: h.by ?? null, details: safeDetails(h.details), change: null, note: null, keys: null
    })),
    ...notes.map((n): TimelineEntry => ({ at: n.at.toISOString(), kind: 'note', action: 'note', outcome: 'success', by: n.by ?? null, details: null, change: null, note: n.body, keys: null }))
  ].sort((x, y) => x.at < y.at ? -1 : x.at > y.at ? 1 : 0))
}
