import { and, arrayOverlaps, desc, eq, inArray, notInArray, sql } from 'drizzle-orm'
import { correctiveAction, correctiveActionEvent, organization } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { isOpen, type CorrectiveKind } from '../../shared/utils/correctiveAction'

/**
 * The one way a corrective action opens (#1126, D478): something the app
 * measures or stores fired. Whatever finds a failure calls this with what it
 * is about, and never decides itself whether it is a new record:
 *
 * - the same thing about the same partner, product, rule… while its record is
 *   **open** is added to it;
 * - once it is **closed and waiting to be checked**, it didn't hold: the
 *   record opens again, all its clocks from now. Unless it happened before the
 *   day it closed (a guest who rates last week's trip today): that is added,
 *   and says nothing about the fix;
 * - otherwise it is a new record.
 *
 * `key` names the one thing that fired (`rating:<id>`), so it counts once
 * however often it is seen. docs/code/83-corrective-actions.md
 */
export interface Trigger {
  key: string
  kind: CorrectiveKind
  /** In our words: no guest's name, nothing typed */
  title: string
  /** partner:<id>, product:<id>, rule:R5… None when nothing can say it happened again */
  subjects?: string[]
  bookingCode?: string | null
  /** The day it happened, which can be before the day it was seen */
  on: string
  facts?: Record<string, string | number>
  /** Typed by the person whose mark this is, already checked */
  words?: string | null
  by?: string | null
}
export interface Raised { id: string, number: number, how: 'opened' | 'again' | 'before' | 'recurred' }

export type CorrectiveTx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]
export const correctiveOrg = async (db: Pick<CorrectiveTx, 'select'> = getAdminDB()) => (await db.select({ id: organization.id }).from(organization).where(eq(organization.isPlatform, true)).limit(1))[0]?.id ?? null
const dayOf = (d: Date) => d.toISOString().slice(0, 10)

/** Opens it, adds to it or opens it again; null when this very thing was counted before */
export async function openCorrectiveAction(t: Trigger): Promise<Raised | null> {
  return getAdminDB().transaction(async (tx) => {
    const org = await correctiveOrg(tx)
    if (!org) return null
    // One at a time, or two things about one partner at once would open two records, and two records could take one number
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('corrective_actions'))`)
    const [seen] = await tx.select({ id: correctiveActionEvent.id }).from(correctiveActionEvent).where(and(eq(correctiveActionEvent.organizationId, org), eq(correctiveActionEvent.triggerKey, t.key))).limit(1)
    if (seen) return null
    const subjects = [...new Set(t.subjects ?? [])]
    const [was] = subjects.length
      ? await tx.select().from(correctiveAction).where(and(eq(correctiveAction.organizationId, org), eq(correctiveAction.kind, t.kind), notInArray(correctiveAction.step, ['held', 'void']), arrayOverlaps(correctiveAction.subjects, subjects))).orderBy(desc(correctiveAction.number)).for('update').limit(1)
      : []
    const event = { organizationId: org, triggerKey: t.key, happenedOn: t.on, facts: { ...t.facts, ...(t.bookingCode ? { booking: t.bookingCode } : {}) }, words: t.words ?? null, doneBy: t.by ?? null }
    if (was) {
      const how = isOpen(was.step) ? 'again' as const : t.on < dayOf(was.closedAt!) ? 'before' as const : 'recurred' as const
      if (how === 'recurred') await again(tx, was)
      await tx.insert(correctiveActionEvent).values({ ...event, actionId: was.id, round: was.round + (how === 'recurred' ? 1 : 0), what: how })
      await trace({ action: how === 'recurred' ? 'corrective.recurred' : 'corrective.seen_again', level: 'platform', userId: t.by, subject: { type: 'corrective_action', id: was.id }, facts: { booking: t.bookingCode } }, tx)
      return { id: was.id, number: was.number, how }
    }
    const [{ n }] = (await tx.execute(sql`select coalesce(max(number), 0) + 1 as n from corrective_action where organization_id = ${org}::uuid`)).rows as [{ n: number }]
    const [made] = await tx.insert(correctiveAction).values({ organizationId: org, number: Number(n), kind: t.kind, subjects, bookingCode: t.bookingCode ?? null, title: t.title.slice(0, 240) }).returning({ id: correctiveAction.id })
    await tx.insert(correctiveActionEvent).values({ ...event, actionId: made!.id, round: 1, what: 'opened' })
    await trace({ action: 'corrective.opened', level: 'platform', userId: t.by, subject: { type: 'corrective_action', id: made!.id }, facts: { booking: t.bookingCode } }, tx)
    return { id: made!.id, number: Number(n), how: 'opened' as const }
  })
}

/** A closed record that didn't hold, held by the caller's lock: another round, every clock from now. What the last one did stays in its events */
export async function again(tx: CorrectiveTx, was: typeof correctiveAction.$inferSelect) {
  await tx.update(correctiveAction).set({
    step: 'contain', round: was.round + 1, openedAt: new Date(), containedAt: null, causeAt: null, cause: null, correctedAt: null, closedAt: null,
    changedKind: null, changedRef: null, checkFrom: null, askedAt: null, updatedAt: new Date()
  }).where(eq(correctiveAction.id, was.id))
}

/** The records about something, the latest first: a source that has to know when one was closed asks here */
export async function recordsAbout(kind: CorrectiveKind, subjects?: string[]) {
  return getAdminDB().select().from(correctiveAction).where(and(eq(correctiveAction.kind, kind), inArray(correctiveAction.step, ['contain', 'cause', 'correct', 'prevent', 'check', 'held']), subjects ? arrayOverlaps(correctiveAction.subjects, subjects) : undefined)).orderBy(desc(correctiveAction.number))
}
