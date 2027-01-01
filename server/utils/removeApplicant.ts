import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { affiliate, affiliateEarning, auditLog, booking, file, groupComment, groupMember, groupPlan, groupTraveller, helpQuestion, invitation, member, organiserProfile, organization, orgApplication, payout, session, settingChange, tester, user as userTable, vehicle } from '~~/server/database/schema'
import { deleteStaffPhoto } from '~~/layers/files/server/utils/staffPhoto'
import { forgetAlbumPeople } from '~~/layers/memories/server/utils/memoryForget'
import { heldOrBooked, wishesWithout } from '~~/layers/groups/server/utils/groupData'
import { dropHuntPlayers } from '~~/layers/trails/server/utils/huntPeople'
import { organiserPhotoPath } from '~~/layers/organisers/shared/utils/organisers'
import { cacheClient } from '~~/server/utils/drivers'
import { getAdminDB } from '~~/server/utils/db-admin'
import { KEPT_NOTHING, REFUND_ON_ITS_WAY, REFUND_STILL_OWED } from '~~/layers/booking/server/utils/referrals'
import { trace } from '../../layers/activity/server/utils/trace'

/**
 * Removes a business that applied and wasn't taken on, because it asked us to
 * (#729, D330): its application, its files (the stored copies too, archived
 * ones included), the business itself, and each account that belongs to
 * nothing else. A one-way door (docs/code/35-one-way-doors.md).
 *
 * A tour organiser taken on goes the same way (#1071, D459), but only once
 * paused, and with nobody on a trip of theirs still to come; past plans lose
 * the link to them and the name and number they had there.
 *
 * Never 82Brands, a host or a partner, nor one approved to sell or waiting for a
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
  organization: ['file', 'invitation', 'member', 'org_application', 'organiser_profile', 'session', 'vehicle', 'vehicle_paper'],
  user: ['account', 'member', 'session', 'two_factor']
}

interface TheirPlans { plans: string[], members: string[], toCome: number }
/** An organiser's plans (#892) are their travellers' too, so they stay and lose the link; none may be a trip somebody else is still going on */
async function theirPlans(tx: Tx, orgId: string): Promise<TheirPlans> {
  // Locked first, and asked about after: a join or a booking this waited for is then seen
  const rows = await tx.select({ id: groupPlan.id, openedBy: groupPlan.openedBy }).from(groupPlan).where(eq(groupPlan.organiserId, orgId)).orderBy(asc(groupPlan.id)).for('update')
  const [{ n } = { n: 0 }] = (await tx.execute(sql`
    select count(*)::int as n from group_plan g where g.organiser_id = ${orgId}::uuid and g.ends_on >= current_date and (
      exists (select 1 from group_member m where m.group_id = g.id and m.left_at is null and m.id is distinct from g.opened_by)
      or exists (select 1 from group_traveller t where t.group_id = g.id and t.removed_at is null and t.member_id is distinct from g.opened_by)
      or exists (select 1 from booking b where b.group_plan_id = g.id and ${heldOrBooked(sql`b`)}))`)).rows as { n: number }[]
  return { plans: rows.map(x => x.id), members: rows.flatMap(x => x.openedBy ?? []), toCome: n }
}
/**
 * Their plans let go of them: no link, closed, and the opener leaves with their
 * name, number, key, comments, wishes and hunts, as anyone who leaves does
 * (D260). Their album photos are gone by now. A title with their name in it
 * goes, and the page shows the occasion; nobody's number is shared any more.
 */
async function leavePlans(tx: Tx, t: TheirPlans, name: string) {
  if (!t.plans.length) return
  const named = name.toLowerCase().split(/[^\p{L}]+/u).filter(w => w.length > 2)
  for (const g of await tx.select({ id: groupPlan.id, plan: groupPlan.plan }).from(groupPlan).where(inArray(groupPlan.id, t.plans)).orderBy(asc(groupPlan.id))) {
    const words = (g.plan.name ?? '').toLowerCase().split(/[^\p{L}]+/u)
    if (named.some(w => words.includes(w))) await tx.update(groupPlan).set({ plan: { ...g.plan, name: undefined } }).where(eq(groupPlan.id, g.id))
  }
  await dropHuntPlayers(tx, t.members)
  await tx.update(groupPlan).set({ organiserId: null, openedBy: null, openNow: false, version: sql`${groupPlan.version} + 1`, ...(t.members.length ? { wishes: wishesWithout(t.members) } : {}) }).where(inArray(groupPlan.id, t.plans))
  await tx.update(groupMember).set({ sharePhone: false }).where(and(inArray(groupMember.groupId, t.plans), eq(groupMember.sharePhone, true)))
  if (!t.members.length) return
  await tx.update(groupMember).set({ leftAt: new Date(), firstName: 'Guest', phone: null, tokenHash: null, flights: null, role: 'member' }).where(inArray(groupMember.id, t.members))
  await tx.update(groupTraveller).set({ firstName: 'Guest', note: null, skips: [] }).where(inArray(groupTraveller.memberId, t.members))
  await tx.update(groupComment).set({ body: '', deletedAt: new Date() }).where(and(inArray(groupComment.memberId, t.members), isNull(groupComment.deletedAt)))
}

/** An organiser's share (#992, D429) that isn't settled: earned and not paid, or on a booking whose trip isn't over and worked out */
async function shareToCome(tx: Tx, orgId: string): Promise<boolean> {
  // The payment list's lock, as paying takes it: one being paid now finishes, and is seen here as paid
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('payouts.build'))`)
  return (await tx.execute(sql`
    select 1 from affiliate a where a.organiser_id = ${orgId}::uuid and (
      exists (select 1 from affiliate_earning e where e.affiliate_id = a.id and e.status = 'owed' and e.amount_pesewas > 0)
      or exists (select 1 from payout p where p.affiliate_id = a.id and p.status <> 'paid')
      or exists (select 1 from booking b where b.affiliate_id = a.id and ${heldOrBooked(sql`b`)}
        -- Just over: the hourly job may not have come to it. Older: only one that can still earn, on credit and not paid yet or with a refund to finish
        and (coalesce((select max(l.on_date) from booking_line l where l.booking_id = b.id), b.on_date) >= current_date - 7
          or (b.on_credit_at is not null and b.status not in ('paid', 'completed')) or ${REFUND_ON_ITS_WAY} or ${REFUND_STILL_OWED})
        and not ${KEPT_NOTHING} and not exists (select 1 from affiliate_earning e where e.booking_id = b.id)))`)).rows.length > 0
}
/**
 * Their row among the affiliates lets go of them. Paid ever, it keeps their
 * name and tax number beside the payments, which the law on accounts asks for,
 * and no history of its changes: that has their account and link. Never paid, nothing is left to keep. Answers the row kept, or null.
 */
async function leaveShare(tx: Tx, orgId: string): Promise<string | null> {
  const [row] = await tx.select({ id: affiliate.id }).from(affiliate).where(eq(affiliate.organiserId, orgId)).for('update').limit(1)
  if (!row) return null
  const paid = await tx.$count(affiliateEarning, and(eq(affiliateEarning.affiliateId, row.id), eq(affiliateEarning.status, 'paid'))) + await tx.$count(payout, eq(payout.affiliateId, row.id)) > 0
  const gone = { organiserId: null, active: false, payoutRecipientRef: null, slug: `gone-${row.id}`.slice(0, 41) }
  await tx.delete(settingChange).where(eq(settingChange.key, `affiliate:${row.id}`))
  if (paid) await tx.update(affiliate).set(gone).where(eq(affiliate.id, row.id))
  else {
    if (await tx.$count(booking, eq(booking.affiliateId, row.id)) + await tx.$count(affiliateEarning, eq(affiliateEarning.affiliateId, row.id))) await tx.update(affiliate).set({ ...gone, name: 'A former organiser', taxId: null }).where(eq(affiliate.id, row.id))
    else await tx.delete(affiliate).where(eq(affiliate.id, row.id))
  }
  return paid ? row.id : null
}

/** The tables with a row that points at this organisation or person, other than the ones that go with it or let go of it */
async function heldBy(tx: Tx, what: keyof typeof GOES_WITH, id: string, letsGo: string[] = []): Promise<string[]> {
  const refs = (await tx.execute(sql`
    select t.relname as "table", a.attname as "column"
    from pg_constraint c join pg_class t on t.oid = c.conrelid join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = (select oid from pg_class where relname = ${what} and relnamespace = 'public'::regnamespace)`)).rows as { table: string, column: string }[]
  const others = refs.filter(r => !GOES_WITH[what].includes(r.table) && !letsGo.includes(`${r.table}.${r.column}`))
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
  // What the old log kept of them stays, by id (D427): what still said who and where goes. Sign-ups before #729 kept the email itself
  await tx.update(auditLog).set({ targetId: null, ipAddress: null, userAgent: null }).where(and(eq(auditLog.targetType, 'email'), sql`lower(${auditLog.targetId}) = ${u.email.toLowerCase()}`))
  await tx.update(auditLog).set({ ipAddress: null, userAgent: null }).where(sql`${auditLog.userId}::text = ${id}`)
  await trace({ action: 'user.remove', userId: by, subject: { type: 'user', id }, facts: { role: u.role, reason: 'applicant_removed' } }, tx)
  return { email: u.email, image: gone?.image ?? null, tokens }
}

/** A stored file that couldn't be deleted: nothing else is, and how many went before it */
class StoreError extends Error {
  constructor(public deleted: number) { super('A stored file could not be deleted') }
}

/** Why not, or everything the removal needs to know */
interface Refused { no: readonly [number, string, string], held?: string[] }
interface Looked { a: { status: string, kind: string }, org: typeof organization.$inferSelect, page: { photoId: string | null, pausedAt: Date | null } | undefined, trips: TheirPlans }

export async function removeApplicant(by: string, orgId: string, input: { confirmSlug: string }, storage: () => Promise<{ delete: (path: string) => Promise<void> }>) {
  const refuse = async (statusCode: number, message: string, reason: string, extra: Record<string, unknown> = {}) => {
    await trace({ action: 'application.removed', userId: by, subject: { type: 'organization', id: orgId }, outcome: 'failure', facts: { reason, ...extra } })
    return new RemoveApplicantError(statusCode, message, reason)
  }

  const storeRefused = (deleted: number) => refuse(502, 'A stored file couldn\'t be deleted, so nothing else was. Try again in a few minutes.', 'storage', { files: deleted })

  /** Every refusal, with everything it asks about locked; a removal looks twice, before their photos go and again as the rest does */
  const look = async (tx: Tx): Promise<Refused | Looked> => {
    // The application, then the business, as a decision locks them. An upload, a decision or a second removal waits here
    const [a] = await tx.select({ status: orgApplication.status, kind: orgApplication.kind }).from(orgApplication).where(eq(orgApplication.organizationId, orgId)).for('update').limit(1)
    const [org] = await tx.select().from(organization).where(eq(organization.id, orgId)).for('update').limit(1)
    if (!org) return { no: [404, 'No such business. It may be removed already.', 'not_found'] }
    const organiser = a?.kind === 'organiser' && a.status === 'approved'
    if (org.isPlatform || org.isHost || org.isPartner || (a?.status === 'approved' && !organiser)) return { no: [409, '82Brands, hosts and partners are never removed here.', 'taken_on'] }
    if (!a) return { no: [409, 'This business never applied, so there is nothing to remove here.', 'no_application'] }
    if (a.status === 'submitted') return { no: [409, 'It is waiting for your answer. Decline it first, then remove it.', 'waiting'] }
    if (input.confirmSlug.trim().toLowerCase() !== String(org.slug ?? '').toLowerCase()) return { no: [400, 'Type the business\'s web address exactly to confirm.', 'address_mismatch'] }
    const [page] = await tx.select({ photoId: organiserProfile.photoId, pausedAt: organiserProfile.pausedAt }).from(organiserProfile).where(eq(organiserProfile.organizationId, orgId)).for('update').limit(1)
    // Paused first (#1071): nobody can join, open or change a trip of theirs while this runs, and they have been told why
    if (organiser && !page?.pausedAt) return { no: [409, 'Pause them first: their page closes and nobody new joins. Then remove them.', 'not_paused'] }
    const trips: TheirPlans = organiser ? await theirPlans(tx, orgId) : { plans: [], members: [], toCome: 0 }
    if (trips.toCome) return { no: [409, `People are still going on ${trips.toCome === 1 ? 'a trip' : `${trips.toCome} trips`} of theirs. Remove them once ${trips.toCome === 1 ? 'it is' : 'they are'} over.`, 'trips_to_come'] }
    if (organiser && await shareToCome(tx, orgId)) return { no: [409, 'They still have a share to come: a trip booked by them that isn\'t over, or money not paid yet. Pay them first, then remove them.', 'share_to_come'] }
    const held = await heldBy(tx, 'organization', orgId, organiser ? ['group_plan.organiser_id', 'affiliate.organiser_id'] : [])
    if (held.length) return { no: [409, `Something else still points at this business (${held.join(', ')}), so it isn't only an applicant. Nothing was removed.`, 'has_records'], held }
    return { a, org, page, trips }
  }

  // Their photos and clips on past trips' albums (#1071, D259), as a guest who is forgotten: while their membership still says which are theirs
  const first = await getAdminDB().transaction(look)
  if ('no' in first) throw await refuse(first.no[0], first.no[1], first.no[2], first.held ? { held: first.held } : {})
  const album = await forgetAlbumPeople(first.trips.members, { userId: by }).catch(async (err) => {
    console.error(`[organisers] an album photo stopped a removal: ${(err as Error).name}`)
    throw await storeRefused(0)
  })

  const r = await getAdminDB().transaction(async (tx): Promise<Refused | { files: number, accounts: { id: string, image: string | null }[], kept: string[], tokens: string[], plans: number, paidOnce: boolean }> => {
    const now = await look(tx)
    if ('no' in now) return now
    const { a, org, page, trips } = now
    await leavePlans(tx, trips, org.name)
    const keptRow = await leaveShare(tx, orgId)

    // The stored copies, before anything is deleted for good: if one can't be, everything above is undone, and the same request, repeated, finishes the job
    const stored = (await tx.select({ path: file.path }).from(file).where(eq(file.organizationId, orgId))).filter(f => f.path !== '')
    // A tour organiser's photo (#892) isn't one of its files
    const photo = organiserPhotoPath(orgId, page?.photoId ?? null)
    if (photo) stored.push({ path: photo })
    if (stored.length) {
      const store = await storage()
      for (const [n, f] of stored.entries()) await store.delete(f.path).catch(() => { throw new StoreError(n) })
    }
    const people = (await tx.select({ id: member.userId }).from(member).where(eq(member.organizationId, orgId))).map(m => m.id)
    // A signed-in tab still names the business in its cached copy: that goes too, below
    const tokens = (await tx.update(session).set({ activeOrganizationId: null }).where(eq(session.activeOrganizationId, orgId)).returning({ token: session.token })).map(s => s.token)
    await tx.delete(orgApplication).where(eq(orgApplication.organizationId, orgId))
    // A car owner's list (#1120): its papers go with each car, before the files they name
    await tx.delete(vehicle).where(eq(vehicle.organizationId, orgId))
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
    // The words typed beside the events about them, why they were paused or sent back, can name them (D426)
    await tx.execute(sql`delete from activity_words w using activity_event e where e.id = w.event_id and e.subject_type = 'organization' and e.subject_id = ${orgId}`)
    // In the same transaction: nothing is removed without its row. Ids and counts, never a name, an address or a number
    await trace({ action: 'application.removed', userId: by, subject: { type: 'organization', id: orgId }, facts: { was: a.status, kind: a.kind, files: stored.length, accounts: accounts.length, plans: trips.plans.length, photos: album.items, ...(keptRow ? { affiliate: keptRow } : {}) }, words: { reason: kept.length ? `accounts kept: ${kept.join(', ')}` : null } }, tx)
    return { files: stored.length, accounts, kept, tokens, plans: trips.plans.length, paidOnce: !!keptRow }
  }).catch(async (err) => {
    if (!(err instanceof StoreError)) throw err
    throw await storeRefused(err.deleted)
  })
  if ('no' in r) throw await refuse(r.no[0], r.no[1], r.no[2], r.held ? { held: r.held } : {})

  // Sessions live in the cache too; and a profile photo goes with its account (#501)
  for (const t of new Set(r.tokens)) await cacheClient.delete(t).catch(() => {})
  for (const p of r.accounts) {
    await cacheClient.delete(`active-sessions-${p.id}`).catch(() => {})
    await deleteStaffPhoto(p.id, p.image)
  }
  return { removed: true as const, files: r.files, accounts: r.accounts.length, kept: r.kept, plans: r.plans, paidOnce: r.paidOnce }
}
