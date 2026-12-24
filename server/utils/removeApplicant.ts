import { eq, inArray, sql } from 'drizzle-orm'
import { file, invitation, member, organization, orgApplication, session, user as userTable } from '~~/server/database/schema'
import { cacheClient } from '~~/server/utils/drivers'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { removeUserAccount, RemoveUserError } from '~~/server/utils/removeUser'

/**
 * Removes a business that applied and wasn't taken on, because it asked us to
 * (#729, D330): its application, its files (the stored copies too, archived
 * ones included), the business itself, and each account that belongs to
 * nothing else. A one-way door (docs/code/35-one-way-doors.md).
 *
 * Never 82Brands, a host or a partner, nor one approved or waiting for a
 * decision; and never one that anything else points at (a booking, a payment,
 * a product, a partnership): that is asked of the database itself, so a table
 * added later is covered without anyone remembering this file.
 */
export class RemoveApplicantError extends Error {
  constructor(public statusCode: number, message: string, public reason: string) {
    super(message)
  }
}

/** All an applicant can have, and so all that is removed. Anything in any other table refuses it */
const REMOVED = ['file', 'invitation', 'member', 'org_application', 'session']

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]

/** The tables with a row that points at this organisation, other than the ones removed with it */
async function heldBy(tx: Tx, orgId: string): Promise<string[]> {
  const refs = (await tx.execute(sql`
    select c.conrelid::regclass::text as "table", a.attname as "column"
    from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'organization'::regclass and cardinality(c.conkey) = 1`)).rows as { table: string, column: string }[]
  const others = refs.map(r => ({ ...r, table: r.table.replaceAll('"', '') })).filter(r => !REMOVED.includes(r.table))
  if (!others.length) throw new Error('No table points at organisations: refusing to remove one unchecked')
  const found = (await tx.execute(sql.join(others.map(r => sql`select ${r.table}::text as "table" where exists (select 1 from ${sql.identifier(r.table)} where ${sql.identifier(r.column)} = ${orgId}::uuid)`), sql` union `))).rows as { table: string }[]
  return found.map(f => f.table).sort()
}

export async function removeApplicant(by: string, orgId: string, input: { confirmSlug: string }, storage: () => Promise<{ delete: (path: string) => Promise<void> }>) {
  const db = getAdminDB()
  const refuse = async (statusCode: number, message: string, reason: string, extra: Record<string, unknown> = {}) => {
    await logAuditEvent({ userId: by, category: 'organization', action: 'application.removed', targetType: 'organization', targetId: orgId, status: 'failure', details: JSON.stringify({ reason, ...extra }) })
    return new RemoveApplicantError(statusCode, message, reason)
  }

  const r = await db.transaction(async (tx) => {
    // Everything below waits for this: an upload, a decision or a second removal can't slip in between
    const [org] = await tx.select().from(organization).where(eq(organization.id, orgId)).for('update').limit(1)
    if (!org) return { no: [404, 'No such business. It may be removed already.', 'not_found'] as const }
    const [a] = await tx.select({ status: orgApplication.status, kind: orgApplication.kind }).from(orgApplication).where(eq(orgApplication.organizationId, orgId)).for('update').limit(1)
    if (org.isPlatform || org.isHost || org.isPartner || a?.status === 'approved') return { no: [409, '82Brands, hosts and partners are never removed here.', 'taken_on'] as const }
    if (!a) return { no: [409, 'This business never applied, so there is nothing to remove here.', 'no_application'] as const }
    if (a.status === 'submitted') return { no: [409, 'It is waiting for your answer. Decline it first, then remove it.', 'waiting'] as const }
    if (input.confirmSlug.trim().toLowerCase() !== String(org.slug ?? '').toLowerCase()) return { no: [400, 'Type the business\'s web address exactly to confirm.', 'address_mismatch'] as const }
    const held = await heldBy(tx, orgId)
    if (held.length) return { no: [409, `Something else still points at this business (${held.join(', ')}), so it isn't only an applicant. Nothing was removed.`, 'has_records'] as const, held }

    // The stored copies first: if one can't be deleted nothing else is, and the same request, repeated, finishes the job
    const files = await tx.select({ id: file.id, path: file.path }).from(file).where(eq(file.organizationId, orgId))
    const stored = files.filter(f => f.path !== '')
    if (stored.length) {
      const store = await storage()
      for (const f of stored) await store.delete(f.path)
    }
    const people = await tx.select({ id: userTable.id, email: userTable.email, role: userTable.role,
      elsewhere: sql<boolean>`exists (select 1 from ${member} m where m.user_id = ${userTable.id} and m.organization_id <> ${orgId}::uuid)` })
      .from(member).innerJoin(userTable, eq(userTable.id, member.userId)).where(eq(member.organizationId, orgId))
    const tokens = (await tx.update(session).set({ activeOrganizationId: null }).where(eq(session.activeOrganizationId, orgId)).returning({ token: session.token })).map(s => s.token)
    await tx.delete(orgApplication).where(eq(orgApplication.organizationId, orgId))
    if (files.length) await tx.delete(file).where(inArray(file.id, files.map(f => f.id)))
    await tx.delete(invitation).where(eq(invitation.organizationId, orgId))
    await tx.delete(member).where(eq(member.organizationId, orgId))
    await tx.delete(organization).where(eq(organization.id, orgId))
    return { status: a.status, kind: a.kind, files: files.length, people, tokens }
  })
  if ('no' in r && r.no) throw await refuse(r.no[0], r.no[1], r.no[2], 'held' in r ? { held: r.held } : {})
  if (!('people' in r)) throw new Error('unreachable')

  // The row that stays: ids and counts, never a name, an address or a number
  await logAuditEvent({ userId: by, category: 'organization', action: 'application.removed', targetType: 'organization', targetId: orgId, status: 'success', details: JSON.stringify({ was: r.status, kind: r.kind, files: r.files, people: r.people.length }) })
  // A signed-in tab still names the business: the cached copy goes
  for (const t of r.tokens) await cacheClient.delete(t).catch(() => {})

  // Then each account with no other business, the way System → Users deletes one (D213); a refusal keeps it and says so
  let accounts = 0
  const kept: string[] = []
  for (const p of r.people) {
    if (p.elsewhere || p.role === 'sys-admin' || p.id === by) {
      kept.push(p.elsewhere ? 'in another business' : 'an administrator')
      continue
    }
    try {
      await removeUserAccount(by, { userId: p.id, confirmEmail: p.email })
      accounts++
    }
    catch (err) {
      if (!(err instanceof RemoveUserError)) console.error(`[applicant] an account of ${orgId} was not deleted: ${err instanceof Error ? err.name : 'error'}`)
      kept.push(err instanceof RemoveUserError && err.reason === 'is_tester' ? 'a tester' : 'not deleted: try System → Users')
    }
  }
  return { removed: true as const, files: r.files, accounts, kept }
}
