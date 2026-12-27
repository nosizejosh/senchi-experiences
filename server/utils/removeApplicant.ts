import { and, eq, sql } from 'drizzle-orm'
import { auditLog, file, helpQuestion, invitation, member, organiserProfile, organization, orgApplication, session, tester, user as userTable } from '~~/server/database/schema'
import { deleteStaffPhoto } from '~~/layers/files/server/utils/staffPhoto'
import { organiserPhotoPath } from '~~/layers/organisers/shared/utils/organisers'
import { cacheClient } from '~~/server/utils/drivers'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'

/**
 * Removes a business that applied and wasn't taken on, because it asked us to
 * (#729, D330): its application, its files (the stored copies too, archived
 * ones included), the business itself, and each account that belongs to
 * nothing else. A one-way door (docs/code/35-one-way-doors.md).
 *
 * Never 82Brands, a host or a partner, nor one approved or waiting for a
 * decision; and never a business or an account that anything else points at (a
 * booking, a payment, a product, a partnership, work done for a host): that is
 * asked of the database's own foreign keys, so a table added later is covered.
 * It all happens in one transaction, the audit row included.
 */
export class RemoveApplicantError extends Error {
  constructor(public statusCode: number, message: string, public reason: string) {
    super(message)
  }
}

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]

/** All an applicant, or its account, can have, and so all that is removed. Anything in any other table stops it */
const GOES_WITH = {
  organization: ['file', 'invitation', 'member', 'org_application', 'organiser_profile', 'session'],
  user: ['account', 'member', 'session', 'two_factor']
}

/** The tables with a row that points at this organisation or person, other than the ones that go with it */
async function heldBy(tx: Tx, what: keyof typeof GOES_WITH, id: string): Promise<string[]> {
  const refs = (await tx.execute(sql`
    select t.relname as "table", a.attname as "column"
    from pg_constraint c join pg_class t on t.oid = c.conrelid join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = (select oid from pg_class where relname = ${what} and relnamespace = 'public'::regnamespace)`)).rows as { table: string, column: string }[]
  const others = refs.filter(r => !GOES_WITH[what].includes(r.table))
  if (!others.length) throw new Error(`No table points at ${what}: refusing to remove one unchecked`)
  const found = (await tx.execute(sql.join(others.map(r => sql`select ${r.table}::text as "table" where exists (select 1 from public.${sql.identifier(r.table)} where ${sql.identifier(r.column)} = ${id}::uuid)`), sql` union `))).rows as { table: string }[]
  return found.map(f => f.table).sort()
}

/** Deletes one account that belonged only to this business, or says why it stays. In the removal's transaction */
async function removeAccount(tx: Tx, by: string, id: string): Promise<{ kept: string } | { email: string, image: string | null, tokens: string[] }> {
  // Locked: someone adding them to another business waits, then finds nobody
  const [u] = await tx.select({ email: userTable.email, role: userTable.role }).from(userTable).where(eq(userTable.id, id)).for('update').limit(1)
  if (!u) return { kept: 'already gone' }
  if (u.role === 'sys-admin' || id === by) return { kept: 'an administrator' }
  if ((await tx.select({ id: member.id }).from(member).where(eq(member.userId, id)).limit(1)).length) return { kept: 'in another business' }
  if ((await tx.select({ id: tester.id }).from(tester).where(eq(tester.userId, id)).limit(1)).length) return { kept: 'a tester' }
  if ((await heldBy(tx, 'user', id)).length) return { kept: 'named on other records' }
  const tokens = (await tx.select({ token: session.token }).from(session).where(eq(session.userId, id))).map(s => s.token)
  await tx.delete(helpQuestion).where(eq(helpQuestion.userId, id))
  const [gone] = await tx.delete(userTable).where(eq(userTable.id, id)).returning({ image: userTable.image })
  // Their audit rows stay, by id: what still said who and where goes. Sign-ups before #729 kept the email itself
  await tx.update(auditLog).set({ targetId: null, ipAddress: null, userAgent: null }).where(and(eq(auditLog.targetType, 'email'), sql`lower(${auditLog.targetId}) = ${u.email.toLowerCase()}`))
  await tx.update(auditLog).set({ ipAddress: null, userAgent: null }).where(sql`${auditLog.userId}::text = ${id}`)
  await tx.insert(auditLog).values({ userId: by, category: 'user_admin', action: 'user.remove', targetType: 'user', targetId: id, status: 'success', details: JSON.stringify({ role: u.role, reason: 'applicant_removed' }) })
  return { email: u.email, image: gone?.image ?? null, tokens }
}

/** A stored file that couldn't be deleted: nothing else is, and how many went before it */
class StoreError extends Error {
  constructor(public deleted: number) { super('A stored file could not be deleted') }
}

export async function removeApplicant(by: string, orgId: string, input: { confirmSlug: string }, storage: () => Promise<{ delete: (path: string) => Promise<void> }>) {
  const refuse = async (statusCode: number, message: string, reason: string, extra: Record<string, unknown> = {}) => {
    await logAuditEvent({ userId: by, category: 'organization', action: 'application.removed', targetType: 'organization', targetId: orgId, status: 'failure', details: JSON.stringify({ reason, ...extra }) })
    return new RemoveApplicantError(statusCode, message, reason)
  }

  const r = await getAdminDB().transaction(async (tx) => {
    // The application, then the business, as a decision locks them. An upload, a decision or a second removal waits here
    const [a] = await tx.select({ status: orgApplication.status, kind: orgApplication.kind }).from(orgApplication).where(eq(orgApplication.organizationId, orgId)).for('update').limit(1)
    const [org] = await tx.select().from(organization).where(eq(organization.id, orgId)).for('update').limit(1)
    if (!org) return { no: [404, 'No such business. It may be removed already.', 'not_found'] as const }
    if (org.isPlatform || org.isHost || org.isPartner || a?.status === 'approved') return { no: [409, '82Brands, hosts and partners are never removed here.', 'taken_on'] as const }
    if (!a) return { no: [409, 'This business never applied, so there is nothing to remove here.', 'no_application'] as const }
    if (a.status === 'submitted') return { no: [409, 'It is waiting for your answer. Decline it first, then remove it.', 'waiting'] as const }
    if (input.confirmSlug.trim().toLowerCase() !== String(org.slug ?? '').toLowerCase()) return { no: [400, 'Type the business\'s web address exactly to confirm.', 'address_mismatch'] as const }
    const held = await heldBy(tx, 'organization', orgId)
    if (held.length) return { no: [409, `Something else still points at this business (${held.join(', ')}), so it isn't only an applicant. Nothing was removed.`, 'has_records'] as const, held }

    // The stored copies first: if one can't be deleted nothing else is, and the same request, repeated, finishes the job
    const stored = (await tx.select({ path: file.path }).from(file).where(eq(file.organizationId, orgId))).filter(f => f.path !== '')
    // A tour organiser's photo (#892) isn't one of its files
    const [face] = await tx.select({ photoId: organiserProfile.photoId }).from(organiserProfile).where(eq(organiserProfile.organizationId, orgId)).limit(1)
    const photo = organiserPhotoPath(orgId, face?.photoId ?? null)
    if (photo) stored.push({ path: photo })
    if (stored.length) {
      const store = await storage()
      for (const [n, f] of stored.entries()) await store.delete(f.path).catch(() => { throw new StoreError(n) })
    }
    const people = (await tx.select({ id: member.userId }).from(member).where(eq(member.organizationId, orgId))).map(m => m.id)
    // A signed-in tab still names the business in its cached copy: that goes too, below
    const tokens = (await tx.update(session).set({ activeOrganizationId: null }).where(eq(session.activeOrganizationId, orgId)).returning({ token: session.token })).map(s => s.token)
    await tx.delete(orgApplication).where(eq(orgApplication.organizationId, orgId))
    await tx.delete(file).where(eq(file.organizationId, orgId))
    await tx.delete(invitation).where(eq(invitation.organizationId, orgId))
    await tx.delete(member).where(eq(member.organizationId, orgId))
    await tx.delete(organization).where(eq(organization.id, orgId))

    const kept: string[] = []
    const accounts: { id: string, image: string | null }[] = []
    for (const id of people) {
      const gone = await removeAccount(tx, by, id)
      if ('kept' in gone) kept.push(gone.kept)
      else {
        accounts.push({ id, image: gone.image })
        tokens.push(...gone.tokens)
      }
    }
    // In the same transaction: nothing is removed without its row. Ids and counts, never a name, an address or a number
    await tx.insert(auditLog).values({ userId: by, category: 'organization', action: 'application.removed', targetType: 'organization', targetId: orgId, status: 'success', details: JSON.stringify({ was: a.status, kind: a.kind, files: stored.length, accounts: accounts.length, kept }) })
    return { files: stored.length, accounts, kept, tokens }
  }).catch(async (err) => {
    if (!(err instanceof StoreError)) throw err
    throw await refuse(502, 'A stored file couldn\'t be deleted, so nothing else was. Try again in a few minutes.', 'storage', { filesDeleted: err.deleted })
  })
  if ('no' in r) throw await refuse(r.no[0], r.no[1], r.no[2], r.held ? { held: r.held } : {})

  // Sessions live in the cache too; and a profile photo goes with its account (#501)
  for (const t of new Set(r.tokens)) await cacheClient.delete(t).catch(() => {})
  for (const p of r.accounts) {
    await cacheClient.delete(`active-sessions-${p.id}`).catch(() => {})
    await deleteStaffPhoto(p.id, p.image)
  }
  return { removed: true as const, files: r.files, accounts: r.accounts.length, kept: r.kept }
}
