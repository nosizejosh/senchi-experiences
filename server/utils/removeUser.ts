import { and, count, eq, ne } from 'drizzle-orm'
import { member, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'

export class RemoveUserError extends Error {
  constructor(public statusCode: number, message: string, public reason: string) {
    super(message)
  }
}

/**
 * Deletes one person for good (#510, D213), a one-way door. A sys-admin with
 * two-step sign-in, who types the person's email; never yourself, never the
 * last sys-admin, never the only owner of an organisation (turn those off
 * with Ban, which keeps memberships and history). A person with history the
 * database won't drop (invitations they sent) is refused the same way.
 * Audited with the person's id and role, never their email.
 */
export async function removeUserAccount(by: string, input: { userId: string, confirmEmail: string }) {
  const db = getAdminDB()
  const [u] = await db.select({ id: userTable.id, email: userTable.email, role: userTable.role, banned: userTable.banned, createdAt: userTable.createdAt })
    .from(userTable).where(eq(userTable.id, input.userId)).limit(1)
  if (!u) throw new RemoveUserError(404, 'No such person', 'not_found')

  const refuse = async (statusCode: number, message: string, reason: string) => {
    await logAuditEvent({ userId: by, category: 'user_admin', action: 'user.remove', targetType: 'user', targetId: u.id, status: 'failure', details: JSON.stringify({ reason }) })
    return new RemoveUserError(statusCode, message, reason)
  }
  if (u.id === by) throw await refuse(409, 'You cannot delete your own account', 'self')
  if (input.confirmEmail.trim().toLowerCase() !== u.email.toLowerCase()) throw await refuse(400, 'Type the person\'s email exactly to confirm', 'email_mismatch')

  if (u.role === 'sys-admin') {
    const [others] = await db.select({ n: count() }).from(userTable).where(and(eq(userTable.role, 'sys-admin'), ne(userTable.id, u.id)))
    if (!others?.n) throw await refuse(409, 'This is the last system administrator. Make someone else one first', 'last_sys_admin')
  }
  const owned = await db.select({ organizationId: member.organizationId }).from(member).where(and(eq(member.userId, u.id), eq(member.role, 'owner')))
  for (const o of owned) {
    const [owners] = await db.select({ n: count() }).from(member).where(and(eq(member.organizationId, o.organizationId), eq(member.role, 'owner'), ne(member.userId, u.id)))
    if (!owners?.n) throw await refuse(409, 'They are the only owner of an organisation. Turn the account off with Ban instead, which keeps it', 'only_owner')
  }
  const [memberships] = await db.select({ n: count() }).from(member).where(eq(member.userId, u.id))

  try {
    await db.delete(userTable).where(eq(userTable.id, u.id))
  }
  catch (err) {
    const code = (err as { code?: string, cause?: { code?: string } })?.code ?? (err as { cause?: { code?: string } })?.cause?.code
    if (code === '23503') throw await refuse(409, 'They have history the system keeps (for example invitations they sent). Turn the account off with Ban instead', 'has_history')
    throw err
  }
  await logAuditEvent({
    userId: by, category: 'user_admin', action: 'user.remove', targetType: 'user', targetId: u.id, status: 'success',
    details: JSON.stringify({ role: u.role, banned: !!u.banned, memberships: memberships?.n ?? 0, createdOn: u.createdAt?.toISOString().slice(0, 10) })
  })
  return { success: true }
}
