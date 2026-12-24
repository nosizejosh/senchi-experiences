import { and, eq, isNull, lte, sql } from 'drizzle-orm'
import { groupMember, groupPlan, memoryInvite, memoryItem, memoryMember, memoryReminder, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { pushHeldLine, pushSettings, sendPush } from '~~/server/utils/push'
import { eraAt } from '../../../shared/shared/utils/ruleSettings'
import { memoryKeptUntil, retentionCutoff } from '../../../booking/shared/utils/retention'
import { retentionEras } from '../../../booking/server/utils/retentionPeriods'
import { anniversaryOf, anniversaryText } from '../../shared/utils/memories'
import { destroyMemory } from './destroyMemory'
import { memoryStorage } from './memoryStore'

/**
 * The album's two nightly jobs (#133, D210, D211). A one-way door
 * (docs/code/35-one-way-doors.md): the first destroys photos for good, the
 * second sends a message to real people. Logs and audits carry counts and
 * ids only.
 */
export const MEMORY_RETENTION_QUEUE = 'memories.retention'
export const MEMORY_ANNIVERSARY_QUEUE = 'memories.anniversary'


/**
 * Every album past its months after the trip's last day (13 by default, the
 * ones in force when the plan was shared, D210, #664): each item through
 * destroyMemory() (both stored copies, then the row), then the album's keys
 * and reminders. The plan stays (D160 already emptied it of people). One
 * day short, nothing goes. An item whose store refuses is
 * left for the next night; one album's trouble never stops the others.
 */
export async function runMemoryRetention(today = new Date().toISOString().slice(0, 10)) {
  const db = getAdminDB()
  const eras = await retentionEras()
  // Every album that could be past its day, by the shortest months there have been; each is then checked exactly (month ends differ)
  const candidates = await db.selectDistinct({ id: groupPlan.id, endsOn: groupPlan.endsOn, createdAt: groupPlan.createdAt }).from(groupPlan)
    .innerJoin(memoryMember, eq(memoryMember.groupId, groupPlan.id))
    .where(lte(groupPlan.endsOn, retentionCutoff(today, Math.min(...eras.map(e => e.rules.albumMonths)))))
  const ended = candidates.filter(g => today > memoryKeptUntil(g.endsOn, eraAt(eras, g.createdAt).albumMonths))
  let items = 0
  let failed = 0
  const storage = ended.length ? await memoryStorage() : null
  for (const g of ended) {
    try {
      const rows = await db.select().from(memoryItem).where(eq(memoryItem.groupId, g.id))
      let left = 0
      for (const it of rows) {
        try {
          await destroyMemory(it, { job: 'retention' }, storage!)
          items++
        }
        catch (err) {
          left++
          failed++
          console.error(`[memories] could not destroy an item: ${(err as Error).message}`)
        }
      }
      // Keys and reminders go once nothing is left in the store; until then the album is closed anyway (requireAlbum)
      if (!left) {
        await db.delete(memoryReminder).where(eq(memoryReminder.groupId, g.id))
        await db.delete(memoryInvite).where(eq(memoryInvite.groupId, g.id))
        await db.delete(memoryMember).where(eq(memoryMember.groupId, g.id))
      }
    }
    catch (err) {
      failed++
      console.error(`[memories] an album could not be ended: ${(err as Error).message}`)
    }
  }
  if (ended.length) {
    await logAuditEvent({ category: 'memories', action: 'albums_ended', targetType: 'memory_album', targetId: today, status: failed ? 'failure' : 'success', details: JSON.stringify({ albums: ended.length, items, failed }) })
  }
  return { albums: ended.length, items, failed }
}

/**
 * The anniversary note (D211), once, on the first anniversary of the trip's
 * last day (a day late if the server was down), to each phone that tapped
 * Remind me on this phone. Each phone is claimed once (`sent_at`) before
 * sending, so a second run or server sends nothing. Through the outbox
 * (D88): held unless messages are live or the member's number was on the
 * allowlist when they tapped (D242). A phone the push service says is gone
 * is deleted.
 */
export async function runMemoryAnniversary(now = new Date()) {
  const db = getAdminDB()
  const today = now.toISOString().slice(0, 10)
  const yesterday = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10)
  const rows = await db.select({
    id: memoryReminder.id, groupId: memoryReminder.groupId, endpoint: memoryReminder.endpoint, p256dh: memoryReminder.p256dh, auth: memoryReminder.auth, allowlisted: memoryReminder.allowlisted,
    code: groupPlan.code, endsOn: groupPlan.endsOn, name: sql<string | null>`${groupPlan.plan}->>'name'`, themeName: theme.name
  }).from(memoryReminder)
    .innerJoin(groupPlan, eq(groupPlan.id, memoryReminder.groupId))
    .innerJoin(memoryMember, eq(memoryMember.id, memoryReminder.memberId))
    .leftJoin(groupMember, eq(groupMember.id, memoryMember.groupMemberId))
    .leftJoin(theme, eq(theme.slug, groupPlan.themeSlug))
    // Someone who left the plan has left the album too (D240): no note
    .where(and(isNull(memoryReminder.sentAt), isNull(groupMember.leftAt)))
  const due = rows.filter(r => [today, yesterday].includes(anniversaryOf(r.endsOn)))
  if (!due.length) return { due: 0, sent: 0, held: 0, notSent: 0 }
  const settings = pushSettings()
  const waiting = new Map<string, number>()
  for (const gid of new Set(due.map(r => r.groupId))) {
    const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(memoryItem).where(eq(memoryItem.groupId, gid))
    waiting.set(gid, n)
  }
  let sent = 0
  let held = 0
  let notSent = 0
  for (const r of due) {
    // Claim it first: never twice, even if the push then fails
    const [claimed] = await db.update(memoryReminder).set({ sentAt: now }).where(and(eq(memoryReminder.id, r.id), isNull(memoryReminder.sentAt))).returning({ id: memoryReminder.id })
    if (!claimed) continue
    const msg = anniversaryText(r.name || r.themeName || 'Your trip', waiting.get(r.groupId) ?? 0, `/g/${r.code}/memories`)
    let outcome: 'sent' | 'held' | 'gone' | 'failed'
    if (settings.missing.length) outcome = 'failed'
    else {
      const res = await sendPush({ endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth }, msg, { email: null, phone: null, allowlisted: r.allowlisted })
      outcome = res.status
    }
    if (outcome === 'sent') sent++
    else if (outcome === 'held') {
      held++
      console.log(pushHeldLine('Album anniversary note', 1))
    }
    else notSent++
    if (outcome === 'gone') await db.delete(memoryReminder).where(eq(memoryReminder.id, r.id))
    else await db.update(memoryReminder).set({ outcome }).where(eq(memoryReminder.id, r.id))
  }
  await logAuditEvent({ category: 'messages', action: 'push_memories_anniversary', targetType: 'memory_album', targetId: today, status: notSent ? 'failure' : held && !sent ? 'held' : 'success', details: JSON.stringify({ due: due.length, sent, held, notSent }) })
  return { due: due.length, sent, held, notSent }
}
