import { and, desc, eq, inArray, ne, or, sql } from 'drizzle-orm'
import { isBrowserOnlyAddress, ORG_LOGO_WORDS, orgLogoKey } from '../../layers/files/shared/utils/orgLogo'
import { v7 as uuidv7 } from 'uuid'
import { file, member, organiserProfile, organization, orgApplication, partnerProfile, partnership } from '../database/schema'
import { D9_SCALE } from '../database/schema/organization'
import { PERCENT_RULES, startScale } from '../../layers/catalogue/shared/utils/percentRules'
import { rulesNow } from './ruleSettings'
import { applicationProblems, APPLICATION_WORDS, applicationWords, APPROVAL_CHECKS, canEditApplication, type ApplicationFields, type ApplicationKind, type ApplicationStatus, type ApprovalCheck } from '../../layers/shared/shared/utils/orgApplication'
import { normalisePhone } from '../../layers/themes/shared/utils/contact'
import { areaNames, FLEET_HOME } from '../../layers/catalogue/shared/utils/fleet'
import { FLEET_RULES } from '../../layers/catalogue/shared/utils/fleetRules'
import { NOT_TAKING_CARS } from '../../layers/catalogue/server/utils/fleetApplicant'
import { fleetList } from '../../layers/catalogue/server/utils/fleetLists'
import { applicantCars, applicantFleet, clearApplicantCars } from '../../layers/catalogue/server/utils/fleetStore'
import { attentionRecipients } from '../../layers/booking/server/utils/attention'
import { trace } from '../../layers/activity/server/utils/trace'
import { getAdminDB } from './db-admin'
import { emailAboutOrg, ownersAndAdmins } from './orgEmail'
import { setOrgKinds } from './orgKinds'
import { ensureShareRow } from '../../layers/organisers/server/utils/organiserShare'
import { slugProblem } from './orgSlug'
import { businessNameProblem } from './plainText'

/**
 * Businesses that sign themselves up (#68, D291). Signing up makes an
 * organisation that is nothing yet: no host, no partner. Its owners and
 * admins fill in an application, 82Brands reviews it in System →
 * Organisations, and only an approval makes it a host (`setOrgKinds()`), which
 * is what every host route checks. A guide, cook or maker (#138, D292) becomes
 * a partner of the host 82Brands chooses. A tour organiser (#892, D415) becomes neither: its form and
 * page are layers/organisers, its review is here. Fails closed: any other state has no access.
 */
type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
export type ApplicationRow = typeof orgApplication.$inferSelect

/** People with cars become 82Brands' own partners (#1120, D530): nobody else stands between */
const asPartner = (kind: string) => kind === 'creator' || kind === 'rides'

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

/** The state of an application this person still has open or declined, or null: one business at a time until it is approved */
export async function openApplication(userId: string): Promise<ApplicationStatus | null> {
  const [row] = await getAdminDB().select({ status: orgApplication.status }).from(orgApplication)
    .innerJoin(member, and(eq(member.organizationId, orgApplication.organizationId), eq(member.role, 'owner')))
    .where(and(eq(member.userId, userId), inArray(orgApplication.status, ['draft', 'submitted', 'changes', 'declined']))).limit(1)
  return (row?.status as ApplicationStatus | undefined) ?? null
}

/**
 * Is this a business 82Brands hasn't taken on: a stranger still, so nothing
 * goes out in its name. Anything that is no platform, host or partner counts,
 * so one whose application was never written is no exception.
 */
export async function isApplying(orgId: string): Promise<boolean> {
  const [o] = await getAdminDB().select({ isPlatform: organization.isPlatform, isHost: organization.isHost, isPartner: organization.isPartner }).from(organization).where(eq(organization.id, orgId)).limit(1)
  return !o || !(o.isPlatform || o.isHost || o.isPartner)
}

/** A tour organiser 82Brands approved (#892): neither host nor partner, so `isApplying` counts it, and it invites nobody and hosts no logo */
async function isApprovedOrganiser(orgId: string): Promise<boolean> {
  const a = await applicationOf(orgId)
  return a?.kind === 'organiser' && a.status === 'approved'
}

/** The longest logo address an organisation keeps */
const LOGO_MAX = 500

/** Why an organisation can't be renamed or readdressed like this, or null: the same rules as at sign-up, and nothing moves while 82Brands reads its application (#68) */
export async function orgChangeProblem(orgId: string, change: { name?: unknown, slug?: unknown, logo?: unknown, metadata?: unknown }): Promise<string | null> {
  const [now] = await getAdminDB().select({ name: organization.name, slug: organization.slug, logo: organization.logo, isPlatform: organization.isPlatform }).from(organization).where(eq(organization.id, orgId)).limit(1)
  const name = change.name != null && change.name !== now?.name
  const slug = change.slug != null && change.slug !== now?.slug
  if ((name || slug) && (await applicationOf(orgId))?.status === 'submitted') return 'You can change its name and address once 82Brands has answered your application.'
  // An organiser's name is the one checked against their ID, and their address is on links people hold (D415)
  if ((name || slug) && await isApprovedOrganiser(orgId)) return 'Your name and address are on your page and the links you\'ve sent. Ask a person to change them.'
  if (change.metadata != null) return 'That can\'t be set here.'
  if (change.logo && (typeof change.logo !== 'string' || change.logo.length > LOGO_MAX)) return 'That logo address is too long.'
  // A new browser-only address is a logo nobody else could see (#751); one already stored doesn't block a rename
  if (typeof change.logo === 'string' && change.logo !== now?.logo && isBrowserOnlyAddress(change.logo)) return ORG_LOGO_WORDS.lasting
  // An uploaded logo is replaced only by another upload, which also deletes the copy it replaces
  if (change.logo !== undefined && change.logo !== now?.logo && orgLogoKey(now?.logo)) return ORG_LOGO_WORDS.uploaded
  const problem = name && !now?.isPlatform ? businessNameProblem(change.name) : null
  return problem ?? (slug ? await slugProblem(String(change.slug)) : null)
}

/** Until approved it can't email people an invitation in the site's name (#68): anyone may sign up and call itself anything */
export async function refuseWhileApplying(orgId: string) {
  if (await isApplying(orgId)) throw fail(403, 'You can invite people once 82Brands approves your business.')
}

/** As its own members read it */
export async function applicationView(a: ApplicationRow) {
  const cars = a.kind === 'rides' ? await applicantCars(a.organizationId) : null
  return {
    kind: a.kind as ApplicationKind,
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
    homeArea: a.homeArea,
    reach: a.reach as ApplicationFields['reach'],
    /** A car owner's list so far (#1120) */
    cars,
    problems: applicationProblems(a as ApplicationFields, cars ?? undefined)
  }
}

export async function saveApplication(orgId: string, fields: Partial<ApplicationFields> & Pick<ApplicationFields, 'kind'>) {
  const db = getAdminDB()
  if (fields.kind === 'rides') {
    // A switch, so a page left open from before says so too
    if ((await rulesNow(FLEET_RULES)).ownersApply !== 'yes') throw fail(409, NOT_TAKING_CARS)
    const areas = (await fleetList('areas')).value
    if (fields.homeArea && !areaNames(areas[FLEET_HOME]).includes(fields.homeArea)) throw fail(400, 'Choose your area from the list.')
  }
  // Only the organisation's own live file (the database refuses another organisation's too)
  if (fields.licenceFileId) {
    const [f] = await db.select({ id: file.id }).from(file).where(and(eq(file.id, fields.licenceFileId), eq(file.organizationId, orgId), eq(file.isActive, true))).limit(1)
    if (!f) throw fail(400, 'Choose the licence from your own Files.')
  }
  // The status is checked again in the write: it may have been sent from another tab
  const saved = await db.transaction(async (tx) => {
    // What another kind was asked stays until this one is sent: somebody may only be looking
    const [a] = await tx.update(orgApplication).set({
      ...fields,
      ...(fields.businessType !== undefined && fields.businessType !== 'registered' ? { registrationNumber: null } : {}),
      ...(fields.licence !== undefined && fields.licence !== 'have' ? { licenceFileId: null } : {})
    }).where(and(eq(orgApplication.organizationId, orgId), ne(orgApplication.kind, 'organiser'), inArray(orgApplication.status, ['draft', 'changes']))).returning()
    // It hasn't joined as anything yet: what it joins as follows the application until 82Brands approves it, then never changes (D25)
    if (a) await tx.update(organization).set({ joinedAs: asPartner(a.kind) ? 'partner' : 'host' }).where(eq(organization.id, orgId))
    return a
  })
  if (!saved) throw await notEditable(orgId)
  return applicationView(saved)
}

async function notEditable(orgId: string) {
  const a = await applicationOf(orgId)
  if (!a) return fail(404, 'This organisation has no application')
  if (a.kind === 'organiser') return fail(409, 'This is an organiser\'s application. Open it at /organise.')
  return canEditApplication(a.status as ApplicationStatus) ? fail(409, 'The application changed. Open it again.') : fail(409, `This application can't be changed now: ${APPLICATION_WORDS[a.status as ApplicationStatus].label.toLowerCase()}.`)
}

export async function submitApplication(org: { id: string, name: string, slug: string | null }, userId: string) {
  const sent = await getAdminDB().transaction(async (tx) => {
    const [a] = await tx.select().from(orgApplication).where(eq(orgApplication.organizationId, org.id)).for('update').limit(1)
    if (!a || a.kind === 'organiser' || !canEditApplication(a.status as ApplicationStatus)) return null
    // Counted under the application's lock, which every change to its cars takes first
    const cars = a.kind === 'rides' ? await applicantCars(org.id, tx) : null
    if (cars && !cars.open) throw fail(409, NOT_TAKING_CARS)
    const problems = applicationProblems(a as ApplicationFields, cars ?? undefined)
    if (problems.length) throw fail(422, 'Your application isn\'t finished', { problems })
    const [done] = await tx.update(orgApplication).set({ status: 'submitted', submittedAt: new Date(), submittedBy: userId, ...(a.kind === 'rides' ? { about: null, licence: null, licenceFileId: null } : { homeArea: null, reach: null }) }).where(eq(orgApplication.id, a.id)).returning()
    return { row: done!, cars }
  })
  if (!sent) throw await notEditable(org.id)
  const { row, cars } = sent
  await trace({ action: 'application.submitted', userId, subject: { type: 'organization', id: org.id }, facts: { kind: row.kind } })
  await emailAboutOrg(attentionRecipients(), `${org.name} applied to sell on the site`, [row.kind === 'rides' ? `${org.name} has sent its application to hire out ${cars?.count === 1 ? 'a car' : `${cars?.count} cars`}.` : `${org.name} has sent its application to become a ${row.kind === 'creator' ? 'partner' : 'host'}.`, '', 'Read it in System, Organisations:', '{base}/admin/82brands/system/organizations'], { orgId: org.id, action: 'application.platform_told' })
  return applicationView(row)
}

/** Applications to read, the longest-waiting first, then the ones sent back or still being written; with who to talk to */
export async function applicationsToReview() {
  const rows = await getAdminDB().select({ a: orgApplication, name: organization.name, slug: organization.slug, placeCountry: organization.placeCountry, createdAt: organization.createdAt, licenceFile: file.originalName, photoId: organiserProfile.photoId, takes: organiserProfile.takes })
    .from(orgApplication).innerJoin(organization, eq(organization.id, orgApplication.organizationId))
    .leftJoin(file, eq(file.id, orgApplication.licenceFileId))
    .leftJoin(organiserProfile, eq(organiserProfile.organizationId, orgApplication.organizationId))
    .where(inArray(orgApplication.status, ['submitted', 'changes', 'draft', 'declined']))
    .orderBy(sql`case ${orgApplication.status} when 'submitted' then 0 when 'changes' then 1 when 'draft' then 2 else 3 end`, orgApplication.submittedAt, desc(organization.createdAt)).limit(200)
  return await Promise.all(rows.map(async r => ({ id: r.a.organizationId, name: r.name, slug: r.slug, signedUpAt: r.createdAt.toISOString(), licenceFile: r.licenceFile, /** An organiser's photo and who they take out (#892) */ photo: r.photoId ? `/api/organiser-photo/${r.a.organizationId}/${r.photoId}` : null, takes: r.takes ?? [], /** A car owner's cars and papers, read on the same screen (#1120) */ fleet: r.a.kind === 'rides' && r.a.status === 'submitted' ? await applicantFleet({ id: r.a.organizationId, placeCountry: r.placeCountry }) : null, ...await applicationView(r.a) })))
}

export type Decision = { action: 'approve', checks: Record<ApprovalCheck, true>, note?: string, hostId?: string, partnerType?: string, /** A car owner's cars as they were read (#1120) */ cars?: { id: string, seenAt: string }[] } | { action: 'changes' | 'decline', note: string }

/** 82Brands' decision on the application it read (`readAt`: when that one was sent); an approval makes it a host, a partner of the host chosen, or an organiser, who is neither (D415) */
export async function decideApplication(orgId: string, d: Decision, readAt: string | null, by: string) {
  const status: ApplicationStatus = d.action === 'approve' ? 'approved' : d.action === 'changes' ? 'changes' : 'declined'
  const db = getAdminDB()
  const [org] = await db.select({ id: organization.id, name: organization.name, slug: organization.slug }).from(organization).where(eq(organization.id, orgId)).limit(1)
  // A guide, cook or maker sells through a host: 82Brands says which (#138, D292)
  const kind = ((await applicationOf(orgId))?.kind ?? 'host') as ApplicationKind
  // Off, they couldn't change what we ask for either
  if (d.action !== 'decline' && kind === 'rides' && (await rulesNow(FLEET_RULES)).ownersApply !== 'yes') throw fail(409, 'Car owners are off. Switch them on in System → Cars for hire first, once the lawyer and the insurer have answered.')
  // A car owner's agreement is with 82Brands itself (Josh, 1 January 2027; D530)
  const [through] = d.action === 'approve' && kind === 'rides'
    ? await db.select({ id: organization.id }).from(organization).where(eq(organization.isPlatform, true)).limit(1)
    : d.action === 'approve' && kind === 'creator' && d.hostId
    ? await db.select({ id: organization.id }).from(organization).where(and(eq(organization.id, d.hostId), eq(organization.isHost, true))).limit(1)
    : []
  if (d.action === 'approve' && asPartner(kind) && !through) throw fail(400, 'Choose the host they\'ll work with')
  // All or nothing: never approved without being a host or partner, nor a partner of a host while still waiting
  const row = await db.transaction(async (tx) => {
    const [r] = await tx.update(orgApplication).set({ status, decisionNote: d.note?.trim() || null, decidedBy: by, decidedAt: new Date() })
      .where(and(eq(orgApplication.organizationId, orgId), eq(orgApplication.kind, kind),
        // Only the one that was read: a business may have sent another since. One declined can be opened again for a change
        or(and(eq(orgApplication.status, 'submitted'), sql`date_trunc('milliseconds', ${orgApplication.submittedAt}) = ${readAt}::timestamptz`), d.action === 'changes' ? eq(orgApplication.status, 'declined') : undefined))).returning()
    if (!r || d.action !== 'approve') return r
    if (through) {
      // The same agreement terms as a partner 82Brands adds by hand (partners/index.post.ts); each rate is the one they send in writing.
      // The number they gave is where bookings to answer are texted: with no answer in time the guest is refunded (D80)
      const whatsappContact = normalisePhone(r.contactPhone)
      await tx.insert(partnerProfile).values({ organizationId: orgId, partnerType: kind === 'rides' ? 'driver' : d.partnerType ?? 'other', status: 'active', whatsappContact }).onConflictDoNothing({ target: partnerProfile.organizationId })
      await tx.insert(partnership).values({ id: uuidv7(), hostOrganizationId: through.id, partnerOrganizationId: orgId, cancellationScale: startScale(D9_SCALE, await rulesNow(PERCENT_RULES)), ratesAreEstimates: false }).onConflictDoNothing({ target: [partnership.hostOrganizationId, partnership.partnerOrganizationId] })
    }
    if (kind === 'rides') await clearApplicantCars(tx, orgId, d.cars ?? [], by)
    // An organiser stays neither: being approved is what opens their page, and no host route answers them
    if (kind === 'organiser') {
      // What they earn is kept from their first booking (#992, D429)
      if (org) await ensureShareRow(tx as never, org)
      return r
    }
    await setOrgKinds(orgId, through ? { isPartner: true } : { isHost: true }, by, 'application approved', tx)
    return r
  })
  if (!row || !org) {
    const now = await applicationOf(orgId)
    if (now?.status === 'submitted') throw fail(409, 'They sent it again since you opened it. Reload the page and read it first.')
    throw now ? fail(409, `This application isn't waiting for a decision (${APPLICATION_WORDS[now.status as ApplicationStatus].label.toLowerCase()}).`) : fail(404, 'No application from this organisation')
  }
  await trace({ action: `application.${status}`, userId: by, subject: { type: 'organization', id: orgId }, facts: { kind: row.kind, ...(d.action === 'approve' ? { ...(through ? { host: through.id } : {}) } : {}) }, words: { about: d.action === 'approve' ? `checked: ${APPROVAL_CHECKS.map(c => c.key).join(', ')}` : null } })
  const w = applicationWords(kind, status)
  await emailAboutOrg(await ownersAndAdmins(orgId), `${org.name}: ${w.title}`, [w.text, ...(row.decisionNote ? ['', 'Our note:', row.decisionNote] : []), '', kind === 'organiser' ? '{base}/organise' : `{base}/admin/${org.slug}${kind === 'rides' && status === 'approved' ? '/cars' : ''}`], { orgId, action: 'application.owner_told' })
  return { status }
}
