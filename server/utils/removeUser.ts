import { and, count, eq, ne, sql } from 'drizzle-orm'
import { member, session as sessionTable, tester, user as userTable } from '~~/server/database/schema'
import { cacheClient } from '~~/server/utils/drivers'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../layers/activity/server/utils/trace'
import { scoutPayBeforeRemoval } from '../../layers/field/server/utils/scoutPay'
import { deleteStaffPhoto } from '~~/layers/files/server/utils/staffPhoto'

export class RemoveUserError extends Error {
  constructor(public statusCode: number, message: string, public reason: string) {
    super(message)
  }
}

/**
 * Deletes one person for good (#510, D213), a one-way door. A sys-admin with
 * two-step sign-in, who types the person's email; never yourself, never the
 * last sys-admin, never the only owner of an organisation (turn those off
 * with Ban, which keeps memberships and history). A tester (paid records)
 * or a person with history the database won't drop (invitations they sent) is
 * refused the same way.
 * Audited with the person's id and role, never their email.
 */
export async function removeUserAccount(by: string, input: { userId: string, confirmEmail: string }) {
  const db = getAdminDB()
  const [u] = await db.select({ id: userTable.id, email: userTable.email, role: userTable.role, banned: userTable.banned, createdAt: userTable.createdAt })
    .from(userTable).where(eq(userTable.id, input.userId)).limit(1)
  if (!u) throw new RemoveUserError(404, 'No such person', 'not_found')

  const refuse = async (statusCode: number, message: string, reason: string) => {
    await trace({ action: 'user.remove', userId: by, subject: { type: 'user', id: u.id }, outcome: 'failure', facts: { reason } })
    return new RemoveUserError(statusCode, message, reason)
  }
  if (u.id === by) throw await refuse(409, 'You cannot delete your own account', 'self')
  if (input.confirmEmail.trim().toLowerCase() !== u.email.toLowerCase()) throw await refuse(400, 'Type the person\'s email exactly to confirm', 'email_mismatch')

  // The "others remain" checks and the delete run in one transaction under a
  // lock, so two people deleting each other at once can't both pass (#510).
  let tokens: string[] = []
  let photo: string | null = null
  // A scout's earnings are read from records that lose their name with them (#1107): written down first, and a month that has its base waits to be worked out
  if (await scoutPayBeforeRemoval(u.id)) throw await refuse(409, 'They earned this month\'s base as a scout, which is worked out when the month ends. Delete them after that, or turn the account off with Ban now', 'unpaid_month')

  const outcome = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('user.remove'))`)
    const [isTester] = await tx.select({ id: tester.id }).from(tester).where(eq(tester.userId, u.id)).limit(1)
    if (isTester) return { reason: 'is_tester', status: 409, message: 'They are a tester, and deleting them would erase their paid test records. Turn the account off with Ban instead' }
    if (u.role === 'sys-admin') {
      const [others] = await tx.select({ n: count() }).from(userTable).where(and(eq(userTable.role, 'sys-admin'), ne(userTable.id, u.id)))
      if (!others?.n) return { reason: 'last_sys_admin', status: 409, message: 'This is the last system administrator. Make someone else one first' }
    }
    const owned = await tx.select({ organizationId: member.organizationId }).from(member).where(and(eq(member.userId, u.id), eq(member.role, 'owner')))
    for (const o of owned) {
      const [owners] = await tx.select({ n: count() }).from(member).where(and(eq(member.organizationId, o.organizationId), eq(member.role, 'owner'), ne(member.userId, u.id)))
      if (!owners?.n) return { reason: 'only_owner', status: 409, message: 'They are the only owner of an organisation. Turn the account off with Ban instead, which keeps it' }
    }
    const [m] = await tx.select({ n: count() }).from(member).where(eq(member.userId, u.id))
    tokens = (await tx.select({ token: sessionTable.token }).from(sessionTable).where(eq(sessionTable.userId, u.id))).map(r => r.token)
    try {
      // The photo as it is now: one changed a moment ago goes too (#501)
      photo = (await tx.delete(userTable).where(eq(userTable.id, u.id)).returning({ image: userTable.image }))[0]?.image ?? null
    }
    catch (err) {
      const code = (err as { code?: string, cause?: { code?: string } })?.code ?? (err as { cause?: { code?: string } })?.cause?.code
      if (code === '23503') return { reason: 'has_history', status: 409, message: 'They have history the system keeps (for example invitations they sent). Turn the account off with Ban instead' }
      throw err
    }
    // In the same transaction: nobody is removed without their line. By id and role, never their email
    await trace({ action: 'user.remove', userId: by, subject: { type: 'user', id: u.id }, facts: { role: u.role, items: m?.n ?? 0 } }, tx)
    return null
  })
  if (outcome) throw await refuse(outcome.status, outcome.message, outcome.reason)

  // Their profile photo goes with them (#501)
  await deleteStaffPhoto(u.id, photo)
  // Sessions live in the cache too (secondaryStorage); drop theirs so a signed-in tab stops at once
  for (const t of tokens) await cacheClient.delete(t).catch(() => {})
  await cacheClient.delete(`active-sessions-${u.id}`).catch(() => {})
  return { success: true }
}
