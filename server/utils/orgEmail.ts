import { and, eq, inArray } from 'drizzle-orm'
import { member, user as userTable } from '../database/schema'
import { receiptSettings } from '../../layers/booking/shared/utils/receipt'
import { logAuditEvent } from './auditLogger'
import { getAdminDB } from './db-admin'
import { resendInstance } from './drivers'
import { safeSubject, sendStatus } from './outbox'

/** The addresses of an organisation's owners and admins; never logged */
export async function ownersAndAdmins(orgId: string): Promise<string[]> {
  return (await getAdminDB().select({ email: userTable.email }).from(member).innerJoin(userTable, eq(userTable.id, member.userId))
    .where(and(eq(member.organizationId, orgId), inArray(member.role, ['owner', 'admin'])))).map(m => m.email)
}

/**
 * One plain email about an organisation, through the outbox (D88): `{base}` in
 * a line becomes the site's address. A failure is kept in the audit log and
 * never undoes what happened. No address is logged (#68, #138).
 */
export async function emailAboutOrg(to: string[], subject: string, lines: string[], o: { orgId: string, action: string }) {
  const s = receiptSettings()
  let status = 'no_address'
  if (to.length && s.missing.length) status = 'not_configured'
  else if (to.length) {
    const res = await resendInstance.emails.send({ from: `${s.brand.name} <${s.from}>`, to, subject: subject.slice(0, 150), text: lines.join('\n').replaceAll('{base}', s.base) })
      .catch((err: Error) => ({ data: null, error: { message: err.message } }))
    status = sendStatus(res as { data?: unknown, error?: unknown })
    if (status === 'failure') console.error(`[org-email] ${o.action} refused: ${safeSubject(String((res.error as { message?: string } | null)?.message ?? ''))}`)
  }
  await logAuditEvent({ category: 'organization', action: o.action, targetType: 'organization', targetId: o.orgId, status: status === 'success' || status === 'held' ? 'success' : 'failure', details: JSON.stringify({ email: status }) })
}
