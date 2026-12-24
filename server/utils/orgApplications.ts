import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { file, member, organization, orgApplication, user as userTable } from '../database/schema'
import { applicationProblems, APPLICATION_WORDS, APPROVAL_CHECKS, canEditApplication, type ApplicationFields, type ApplicationStatus, type ApprovalCheck } from '../../layers/shared/shared/utils/orgApplication'
import { attentionRecipients } from '../../layers/booking/server/utils/attention'
import { receiptSettings } from '../../layers/booking/shared/utils/receipt'
import { logAuditEvent } from './auditLogger'
import { getAdminDB } from './db-admin'
import { resendInstance } from './drivers'
import { setOrgKinds } from './orgKinds'
import { safeSubject, sendStatus } from './outbox'

/**
 * Businesses that sign themselves up (#68, D291). Signing up makes an
 * organisation that is nothing yet: no host, no partner. Its owners and
 * admins fill in an application, 82Brands reviews it in System →
 * Organisations, and only an approval makes it a host (`setOrgKinds()`), which
 * is what every host route checks. Fails closed: any other state has no access.
 */
type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
export type ApplicationRow = typeof orgApplication.$inferSelect

const fail = (statusCode: number, statusMessage: string, data?: unknown) => createError({ statusCode, statusMessage, data })

/** The organisation a business made for itself: joined as a host by self sign-up, but no host until approved */
export async function startApplication(db: Db | Tx, orgId: string) {
  await db.update(organization).set({ joinedAs: 'host', joinedVia: 'self_signup', isHost: false, hostSince: null }).where(eq(organization.id, orgId))
  await db.insert(orgApplication).values({ id: uuidv7(), organizationId: orgId, kind: 'host' }).onConflictDoNothing({ target: orgApplication.organizationId })
}

export async function applicationOf(orgId: string): Promise<ApplicationRow | null> {
  const [a] = await getAdminDB().select().from(orgApplication).where(eq(orgApplication.organizationId, orgId)).limit(1)
  return a ?? null
}

/** Someone with an application still open finishes it before starting another business */
export async function hasOpenApplication(userId: string): Promise<boolean> {
  const [row] = await getAdminDB().select({ id: orgApplication.id }).from(orgApplication)
    .innerJoin(member, and(eq(member.organizationId, orgApplication.organizationId), eq(member.role, 'owner')))
    .where(and(eq(member.userId, userId), inArray(orgApplication.status, ['draft', 'submitted', 'changes', 'declined']))).limit(1)
  return !!row
}

/** Is this a business 82Brands hasn't approved: a stranger still, so nothing goes out in its name */
export async function isApplying(orgId: string): Promise<boolean> {
  const a = await applicationOf(orgId)
  return !!a && a.status !== 'approved'
}

/** Until approved it can't email people an invitation in the site's name (#68): anyone may sign up and call itself anything */
export async function refuseWhileApplying(orgId: string) {
  if (await isApplying(orgId)) throw fail(403, 'You can invite people once 82Brands approves your business.')
}

/** As its own members read it */
export function applicationView(a: ApplicationRow) {
  return {
    kind: a.kind,
    status: a.status as ApplicationStatus,
    businessType: a.businessType as ApplicationFields['businessType'],
    registrationNumber: a.registrationNumber,
    about: a.about,
    area: a.area,
    contactName: a.contactName,
    contactPhone: a.contactPhone,
    licence: a.licence as ApplicationFields['licence'],
    licenceFileId: a.licenceFileId,
    submittedAt: a.submittedAt?.toISOString() ?? null,
    decisionNote: a.decisionNote,
    decidedAt: a.decidedAt?.toISOString() ?? null,
    problems: applicationProblems(a as ApplicationFields)
  }
}

export async function saveApplication(orgId: string, fields: ApplicationFields) {
  const db = getAdminDB()
  // Only the organisation's own live file (the database refuses another organisation's too)
  if (fields.licenceFileId) {
    const [f] = await db.select({ id: file.id }).from(file).where(and(eq(file.id, fields.licenceFileId), eq(file.organizationId, orgId), eq(file.isActive, true))).limit(1)
    if (!f) throw fail(400, 'Choose the licence from your own Files.')
  }
  // The status is checked again in the write: it may have been sent from another tab
  const [saved] = await db.update(orgApplication).set({
    ...fields,
    registrationNumber: fields.businessType === 'registered' ? fields.registrationNumber : null,
    licenceFileId: fields.licence === 'have' ? fields.licenceFileId : null
  }).where(and(eq(orgApplication.organizationId, orgId), inArray(orgApplication.status, ['draft', 'changes']))).returning()
  if (!saved) throw await notEditable(orgId)
  return applicationView(saved)
}

async function notEditable(orgId: string) {
  const a = await applicationOf(orgId)
  if (!a) return fail(404, 'This organisation has no application')
  return canEditApplication(a.status as ApplicationStatus) ? fail(409, 'The application changed. Open it again.') : fail(409, `This application can't be changed now: ${APPLICATION_WORDS[a.status as ApplicationStatus].label.toLowerCase()}.`)
}

export async function submitApplication(org: { id: string, name: string, slug: string | null }, userId: string) {
  const row = await getAdminDB().transaction(async (tx) => {
    const [a] = await tx.select().from(orgApplication).where(eq(orgApplication.organizationId, org.id)).for('update').limit(1)
    if (!a || !canEditApplication(a.status as ApplicationStatus)) return null
    const problems = applicationProblems(a as ApplicationFields)
    if (problems.length) throw fail(422, 'Your application isn\'t finished', { problems })
    const [done] = await tx.update(orgApplication).set({ status: 'submitted', submittedAt: new Date(), submittedBy: userId }).where(eq(orgApplication.id, a.id)).returning()
    return done!
  })
  if (!row) throw await notEditable(org.id)
  await logAuditEvent({ userId, category: 'organization', action: 'application.submitted', targetType: 'organization', targetId: org.id, status: 'success', details: JSON.stringify({ kind: row.kind }) })
  await email(attentionRecipients(), `${org.name} applied to sell on the site`, [`${org.name} has sent its application to become a ${row.kind}.`, '', 'Read it in System, Organisations:', '{base}/admin/82brands/system/organizations'], { orgId: org.id, action: 'application.platform_told' })
  return applicationView(row)
}

/** Applications to read, the longest-waiting first, then the ones sent back or still being written; with who to talk to */
export async function applicationsToReview() {
  const rows = await getAdminDB().select({ a: orgApplication, name: organization.name, slug: organization.slug, createdAt: organization.createdAt, licenceFile: file.originalName })
    .from(orgApplication).innerJoin(organization, eq(organization.id, orgApplication.organizationId))
    .leftJoin(file, eq(file.id, orgApplication.licenceFileId))
    .where(inArray(orgApplication.status, ['submitted', 'changes', 'draft', 'declined']))
    .orderBy(sql`case ${orgApplication.status} when 'submitted' then 0 when 'changes' then 1 when 'draft' then 2 else 3 end`, orgApplication.submittedAt, desc(organization.createdAt)).limit(200)
  return rows.map(r => ({ id: r.a.organizationId, name: r.name, slug: r.slug, signedUpAt: r.createdAt.toISOString(), licenceFile: r.licenceFile, ...applicationView(r.a) }))
}

export type Decision = { action: 'approve', checks: Record<ApprovalCheck, true>, note?: string } | { action: 'changes' | 'decline', note: string }

/** 82Brands' decision on a submitted application; an approval makes the organisation a host */
export async function decideApplication(orgId: string, d: Decision, by: string) {
  const status: ApplicationStatus = d.action === 'approve' ? 'approved' : d.action === 'changes' ? 'changes' : 'declined'
  const db = getAdminDB()
  const [org] = await db.select({ id: organization.id, name: organization.name, slug: organization.slug }).from(organization).where(eq(organization.id, orgId)).limit(1)
  const [row] = await db.update(orgApplication).set({ status, decisionNote: d.note?.trim() || null, decidedBy: by, decidedAt: new Date() })
    .where(and(eq(orgApplication.organizationId, orgId), eq(orgApplication.status, 'submitted'))).returning()
  if (!row || !org) {
    const now = await applicationOf(orgId)
    throw now ? fail(409, `This application isn't waiting for a decision (${APPLICATION_WORDS[now.status as ApplicationStatus].label.toLowerCase()}).`) : fail(404, 'No application from this organisation')
  }
  if (status === 'approved') {
    try {
      await setOrgKinds(orgId, { isHost: true }, by, 'application approved')
    }
    catch (err) {
      // Never approved without being a host: back to waiting, to decide again
      await db.update(orgApplication).set({ status: 'submitted', decidedAt: null, decidedBy: null }).where(eq(orgApplication.id, row.id))
      throw err
    }
  }
  await logAuditEvent({ userId: by, category: 'organization', action: `application.${status}`, targetType: 'organization', targetId: orgId, status: 'success', details: JSON.stringify({ kind: row.kind, ...(d.action === 'approve' ? { checked: APPROVAL_CHECKS.map(c => c.key) } : {}) }) })
  const owners = (await db.select({ email: userTable.email }).from(member).innerJoin(userTable, eq(userTable.id, member.userId))
    .where(and(eq(member.organizationId, orgId), inArray(member.role, ['owner', 'admin'])))).map(m => m.email)
  const w = APPLICATION_WORDS[status]
  await email(owners, `${org.name}: ${w.title}`, [w.text, ...(row.decisionNote ? ['', 'Our note:', row.decisionNote] : []), '', `{base}/admin/${org.slug}`], { orgId, action: 'application.owner_told' })
  return { status }
}

/** One email through the outbox (D88); a failure is kept in the audit log and never undoes what happened. No address is logged */
async function email(to: string[], subject: string, lines: string[], o: { orgId: string, action: string }) {
  const s = receiptSettings()
  let status = 'no_address'
  if (to.length && s.missing.length) status = 'not_configured'
  else if (to.length) {
    const res = await resendInstance.emails.send({ from: `${s.appName} <${s.from}>`, to, subject: subject.slice(0, 150), text: lines.join('\n').replaceAll('{base}', s.base) })
      .catch((err: Error) => ({ data: null, error: { message: err.message } }))
    status = sendStatus(res as { data?: unknown, error?: unknown })
    if (status === 'failure') console.error(`[applications] email refused: ${safeSubject(String((res.error as { message?: string } | null)?.message ?? ''))}`)
  }
  await logAuditEvent({ category: 'organization', action: o.action, targetType: 'organization', targetId: o.orgId, status: status === 'success' || status === 'held' ? 'success' : 'failure', details: JSON.stringify({ email: status }) })
}
