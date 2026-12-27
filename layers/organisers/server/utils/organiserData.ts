import { and, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm'
import sharp from 'sharp'
import { v7 as uuidv7 } from 'uuid'
import type { H3Event } from 'h3'
import { member, organiserProfile, organization, orgApplication } from '~~/server/database/schema'
import { getAuthSession, requireAuth } from '~~/server/utils/auth'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { getAdminDB } from '~~/server/utils/db-admin'
import { startApplication, openApplication } from '~~/server/utils/orgApplications'
import { emailAboutOrg, ownersAndAdmins } from '~~/server/utils/orgEmail'
import { slugProblem } from '~~/server/utils/orgSlug'
import { businessNameProblem } from '~~/server/utils/plainText'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { isTenantSignupEnabled } from '~~/server/utils/tenantSignup'
import { trace } from '../../../activity/server/utils/trace'
import { attentionRecipients } from '../../../booking/server/utils/attention'
import { orgFileStorage } from '../../../files/server/utils/orgFiles'
import { sniffFileType } from '../../../files/shared/utils/orgFiles'
import { canEditApplication, type ApplicationStatus } from '../../../shared/shared/utils/orgApplication'
import { normalisePhone } from '../../../themes/shared/utils/contact'
import { siteBrand } from '../../../themes/shared/utils/siteBrand'
import { ORGANISER_AGREEMENT, ORGANISER_GROUPS, organiserLine, organiserMissing, organiserPhotoPath, organiserSlug } from '../../shared/utils/organisers'
import { ORGANISER_RULES } from '../../shared/utils/organiserRules'

/**
 * Tour organisers (#892, D415): their account, which is an organisation whose
 * application is of kind `organiser` (D291's machinery and review), the page
 * other people see, and the pause. An approved organiser is neither host nor
 * partner, so every back-office route refuses them. Fails closed: `live` is
 * the switch on, approved and not paused, asked at each request.
 */
type Db = ReturnType<typeof getAdminDB>
const fail = (statusCode: number, statusMessage: string, data?: unknown) => createError({ statusCode, statusMessage, data })

export const organisersOn = async () => (await rulesNow(ORGANISER_RULES)).open === 'on'

const COLUMNS = {
  id: organization.id, name: organization.name, slug: organization.slug,
  kind: orgApplication.kind, status: orgApplication.status, note: orgApplication.decisionNote, submittedAt: orgApplication.submittedAt,
  phone: orgApplication.contactPhone, licence: orgApplication.licence, about: orgApplication.about,
  photoId: organiserProfile.photoId, line: organiserProfile.line, takes: organiserProfile.takes, pausedAt: organiserProfile.pausedAt, pausedReason: organiserProfile.pausedReason
}
const query = (db: Pick<Db, 'select'>) => db.select(COLUMNS).from(organization)
  .innerJoin(orgApplication, eq(orgApplication.organizationId, organization.id))
  .leftJoin(organiserProfile, eq(organiserProfile.organizationId, organization.id))
export type OrganiserRow = Awaited<ReturnType<typeof query>>[number]

export const isLive = (o: Pick<OrganiserRow, 'kind' | 'status' | 'pausedAt'>, on: boolean) => on && o.kind === 'organiser' && o.status === 'approved' && !o.pausedAt
export const photoAddress = (o: { id: string, photoId: string | null }) => o.photoId ? `/api/organiser-photo/${o.id}/${o.photoId}` : null
const photoKey = (orgId: string, photoId: string) => organiserPhotoPath(orgId, photoId)!

export async function organiserById(id: string): Promise<OrganiserRow | null> {
  const [o] = await query(getAdminDB()).where(and(eq(organization.id, id), eq(orgApplication.kind, 'organiser'))).limit(1)
  return o ?? null
}
export async function organiserBySlug(slug: string): Promise<OrganiserRow | null> {
  const [o] = await query(getAdminDB()).where(and(eq(organization.slug, slug), eq(orgApplication.kind, 'organiser'))).limit(1)
  return o ?? null
}

/**
 * This person's organiser account; or, when they have none, the business they
 * made at sign-up and have written nothing about yet, which the first save
 * turns into one. A business that is a host, a partner or applying to sell is
 * never taken over.
 */
export async function organiserOf(userId: string): Promise<{ mine: OrganiserRow | null, blank: OrganiserRow | null }> {
  const rows = await query(getAdminDB()).innerJoin(member, and(eq(member.organizationId, organization.id), eq(member.userId, userId), eq(member.role, 'owner')))
    .where(or(eq(orgApplication.kind, 'organiser'), and(eq(orgApplication.status, 'draft'), eq(organization.isHost, false), eq(organization.isPartner, false), eq(organization.isPlatform, false), isNull(orgApplication.about), isNull(orgApplication.contactPhone), isNull(orgApplication.licenceFileId))))
  return { mine: rows.find(r => r.kind === 'organiser') ?? null, blank: rows.find(r => r.kind !== 'organiser') ?? null }
}

/** Their own page as they fill it in */
export function organiserView(o: OrganiserRow) {
  const answers = { name: o.name, photo: !!o.photoId, line: o.line, takes: o.takes ?? [], phone: o.phone, licence: o.licence as 'have' | 'applied' | 'none' | null }
  return { slug: o.slug, status: o.status as ApplicationStatus, paused: !!o.pausedAt, pausedReason: o.pausedAt ? o.pausedReason : null, note: ['changes', 'declined', 'approved'].includes(o.status) ? o.note : null, ...answers, photo: photoAddress(o), missing: organiserMissing(answers) }
}

/** Signed in, approved, not paused and organisers on: who may open a trip or read a number shared with them */
export async function requireLiveOrganiser(event: H3Event) {
  const user = await requireAuth(event)
  const { mine } = await organiserOf(user.id)
  if (!mine) throw fail(403, 'Only an approved organiser can do that.')
  if (!isLive(mine, await organisersOn())) throw fail(403, mine.pausedAt ? 'Your page is paused, so this is closed for now. Ask a person.' : 'You can do this once your page is approved.')
  return { user, org: mine }
}

/** The name on a page strangers trust: a business name's rules, and never the site's own */
function nameProblem(name: string): string | null {
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  const b = siteBrand()
  if ([b.name, b.short].some(n => plain(n).length > 3 && plain(name).includes(plain(n)))) return 'That name is taken. Choose another.'
  if (/\d{4}/.test(name)) return 'Leave numbers out of your name.'
  return businessNameProblem(name)
}

/** A free address made from a name: the name's own, then -2, -3 … */
async function freeSlug(name: string, own: string | null): Promise<string> {
  const base = organiserSlug(name)
  if (base.length < 2) throw fail(400, 'Use letters in your name.')
  for (let i = 1; i <= 30; i++) {
    const s = i === 1 ? base : `${base}-${i}`
    if (s === own || !(await slugProblem(s))) return s
  }
  throw fail(409, 'That name is taken. Add another word to it.')
}

export interface OrganiserFields { name: string, line: string | null, takes: string[], phone: string | null, licence: 'have' | 'applied' | 'none' | null }

/** Checks what they wrote: an empty box is fine until it is sent */
export function cleanOrganiser(f: OrganiserFields): OrganiserFields {
  const line = organiserLine(f.line)
  if (line === false) throw fail(400, 'Keep your line to 160 letters, with no links or phone numbers.')
  const phone = f.phone?.trim() ? normalisePhone(f.phone) : null
  if (f.phone?.trim() && !phone) throw fail(400, 'Give a phone number, like 024 555 0142.')
  const known = new Set<string>(ORGANISER_GROUPS.map(g => g.key))
  return { name: f.name.replace(/\s+/g, ' ').trim(), line, takes: [...new Set(f.takes)].filter(k => known.has(k)), phone, licence: f.licence }
}

/**
 * Saves the form, finished or not. The first save makes the account: from the
 * empty business of someone who just signed up, or a new one for a person who
 * already has a login. After approval only the line and who they take out can
 * change: 82Brands checked the name and the photo was of the person it saw.
 */
export async function saveOrganiser(userId: string, raw: OrganiserFields) {
  const f = cleanOrganiser(raw)
  const db = getAdminDB()
  const { mine, blank } = await organiserOf(userId)
  const was = mine ?? blank
  if (mine && mine.status === 'approved') {
    if (!f.line || f.line.length < 10 || !f.takes.length) throw fail(400, 'Your page needs a line of at least 10 letters, and who you take out.')
    await db.update(organiserProfile).set({ line: f.line, takes: f.takes }).where(eq(organiserProfile.organizationId, mine.id))
    return organiserView((await organiserById(mine.id))!)
  }
  if (mine && !canEditApplication(mine.status as ApplicationStatus)) throw fail(409, mine.status === 'submitted' ? 'A person is reading it, so it can\'t be changed just now.' : 'This can\'t be changed. Write to us.')
  const problem = nameProblem(f.name)
  if (problem) throw fail(400, problem)
  if (!was) {
    if (!isTenantSignupEnabled()) throw fail(403, 'New organisers are by invitation for now. Ask a person.')
    const open = await openApplication(userId)
    if (open) throw fail(409, open === 'declined' ? 'We declined your last application. Write to us before you apply again.' : 'You already have a business waiting for an answer. Finish that one first.')
  }
  const slug = was && f.name === was.name ? was.slug! : await freeSlug(f.name, was?.slug ?? null)
  const id = was?.id ?? uuidv7()
  await db.transaction(async (tx) => {
    if (!was) {
      // One at a time for a person: two tabs saving at once make one account
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`organiser:${userId}`}))`)
      const [again] = await tx.select({ id: member.id }).from(member).innerJoin(orgApplication, eq(orgApplication.organizationId, member.organizationId)).where(and(eq(member.userId, userId), eq(member.role, 'owner'), inArray(orgApplication.status, ['draft', 'submitted', 'changes', 'declined']))).limit(1)
      if (again) throw fail(409, 'You started this in another tab. Reload the page.')
      await tx.insert(organization).values({ id, name: f.name, slug })
      await startApplication(tx, id)
      await tx.insert(member).values({ id: uuidv7(), organizationId: id, userId, role: 'owner' })
    }
    // The status again in the write: it may have been sent from another tab
    const [a] = await tx.update(orgApplication).set({ kind: 'organiser', businessType: 'person', about: f.line, contactName: f.name, contactPhone: f.phone, licence: f.licence })
      .where(and(eq(orgApplication.organizationId, id), inArray(orgApplication.status, ['draft', 'changes']))).returning({ id: orgApplication.id })
    if (!a) throw fail(409, 'It changed in another tab. Reload the page.')
    await tx.update(organization).set({ name: f.name, slug, joinedAs: 'organiser' }).where(eq(organization.id, id))
    await tx.insert(organiserProfile).values({ organizationId: id, line: f.line, takes: f.takes }).onConflictDoUpdate({ target: organiserProfile.organizationId, set: { line: f.line, takes: f.takes } })
  })
  return organiserView((await organiserById(id))!)
}

/** Sends it to 82Brands, who read it in System → Organisations like any other application (D291) */
export async function sendOrganiser(userId: string) {
  const { mine } = await organiserOf(userId)
  if (!mine) throw fail(404, 'Fill in your page first.')
  const v = organiserView(mine)
  if (v.missing.length) throw fail(422, v.missing[0]!.message, { missing: v.missing })
  await getAdminDB().transaction(async (tx) => {
    const [a] = await tx.update(orgApplication).set({ status: 'submitted', submittedAt: new Date(), submittedBy: userId })
      .where(and(eq(orgApplication.organizationId, mine.id), inArray(orgApplication.status, ['draft', 'changes']))).returning({ id: orgApplication.id })
    if (!a) throw fail(409, 'It was sent already.')
    await tx.update(organiserProfile).set({ agreedVersion: ORGANISER_AGREEMENT, agreedAt: new Date() }).where(eq(organiserProfile.organizationId, mine.id))
  })
  await logAuditEvent({ userId, category: 'organization', action: 'application.submitted', targetType: 'organization', targetId: mine.id, status: 'success', details: JSON.stringify({ kind: 'organiser', agreement: ORGANISER_AGREEMENT }) })
  await emailAboutOrg(attentionRecipients(), `${mine.name} applied to organise trips`, [`${mine.name} has sent their page to become a tour organiser.`, '', 'Ring them, then answer in System, Organisations:', '{base}/admin/82brands/system/organizations'], { orgId: mine.id, action: 'application.platform_told' })
  return organiserView((await organiserById(mine.id))!)
}

/* ----- The photo ----- */

/** The side of the square kept, in pixels: three times the page's largest */
const PHOTO_EDGE = 480
/** Only a picture we drew ourselves is kept (D296, D323): decoded, turned upright, cropped square, written again without its hidden data */
export async function drawOrganiserPhoto(bytes: Uint8Array): Promise<Buffer> {
  if (!sniffFileType(bytes)?.startsWith('image/')) throw fail(415, 'Choose a JPG, PNG or WebP picture.')
  try {
    return await sharp(Buffer.from(bytes), { limitInputPixels: 50_000_000, failOn: 'error' }).rotate().resize(PHOTO_EDGE, PHOTO_EDGE, { fit: 'cover', position: 'attention' }).webp({ quality: 82 }).toBuffer()
  }
  catch {
    throw fail(422, 'I couldn\'t read that picture. Try another.')
  }
}

/** Their photo, while they can still change their page; once approved a new one goes past a person */
export async function setOrganiserPhoto(userId: string, bytes: Uint8Array) {
  const { mine } = await organiserOf(userId)
  if (!mine) throw fail(409, 'Say what people should call you first.')
  if (!canEditApplication(mine.status as ApplicationStatus)) throw fail(409, mine.status === 'approved' ? 'We checked this photo against your ID. Ask a person to change it.' : 'A person is reading it, so it can\'t be changed just now.')
  const picture = await drawOrganiserPhoto(bytes)
  const storage = await orgFileStorage()
  const photoId = uuidv7()
  await storage.upload(picture, photoKey(mine.id, photoId), 'image/webp')
  const old = await getAdminDB().transaction(async (tx) => {
    const [a] = await tx.select({ status: orgApplication.status }).from(orgApplication).where(eq(orgApplication.organizationId, mine.id)).for('update')
    if (!a || !canEditApplication(a.status as ApplicationStatus)) return false
    const [p] = await tx.select({ photoId: organiserProfile.photoId }).from(organiserProfile).where(eq(organiserProfile.organizationId, mine.id)).for('update')
    await tx.update(organiserProfile).set({ photoId }).where(eq(organiserProfile.organizationId, mine.id))
    return p?.photoId ?? null
  }).catch(async (err) => {
    await storage.delete(photoKey(mine.id, photoId)).catch(() => {})
    throw err
  })
  const gone = old === false ? photoId : old
  if (gone) await storage.delete(photoKey(mine.id, gone)).catch(() => console.warn(`[organisers] a replaced photo of ${mine.id} was not deleted`))
  if (old === false) throw fail(409, 'A person is reading it, so it can\'t be changed just now.')
  return organiserView((await organiserById(mine.id))!)
}

/** The stored photo for whoever may see it: anyone while the page is live; before that and while paused, its owner and sys-admins */
export async function organiserPhoto(event: H3Event, orgId: string, photoId: string) {
  const none = () => fail(404, 'Photo not found')
  if (!/^[0-9a-f-]{36}$/i.test(orgId) || !/^[0-9a-f-]{36}$/i.test(photoId)) throw none()
  const o = await organiserById(orgId)
  if (!o || o.photoId !== photoId) throw none()
  const live = isLive(o, await organisersOn())
  if (!live) {
    const session = await getAuthSession(event)
    const u = session?.user as { id: string, role?: string } | undefined
    if (!u || (u.role !== 'sys-admin' && (await organiserOf(u.id)).mine?.id !== orgId)) throw none()
  }
  const bytes = await (await orgFileStorage()).read(photoKey(orgId, photoId))
  if (!bytes) throw none()
  return { bytes, live }
}
/* ----- 82Brands' side ----- */

/** Everyone approved, for System → Organisations: who they are and whether they're paused */
export async function approvedOrganisers() {
  const rows = await query(getAdminDB()).where(and(eq(orgApplication.kind, 'organiser'), eq(orgApplication.status, 'approved'), ne(organization.isPlatform, true))).orderBy(organization.name).limit(500)
  const trips = new Map((await getAdminDB().execute(sql`select organiser_id::text id, count(*)::int n from group_plan where open_now and on_date >= current_date and forgotten_at is null and organiser_id is not null group by 1`)).rows.map(r => [String(r.id), Number(r.n)]))
  return rows.map(o => ({ id: o.id, name: o.name, slug: o.slug, photo: photoAddress(o), phone: o.phone, paused: !!o.pausedAt, reason: o.pausedAt ? o.pausedReason : null, trips: trips.get(o.id) ?? 0 }))
}

/** Pauses or opens an organiser again: nobody new joins and their page closes at once; people already in keep their plan. Emailed with the reason */
export async function pauseOrganiser(orgId: string, paused: boolean, reason: string, by: string) {
  const o = await organiserById(orgId)
  if (!o || o.status !== 'approved') throw fail(404, 'No approved organiser here.')
  await getAdminDB().transaction(async (tx) => {
    const [done] = await tx.update(organiserProfile).set({ pausedAt: paused ? new Date() : null, pausedBy: paused ? by : null, pausedReason: paused ? reason : null })
      .where(and(eq(organiserProfile.organizationId, orgId), paused ? isNull(organiserProfile.pausedAt) : sql`${organiserProfile.pausedAt} is not null`)).returning({ id: organiserProfile.organizationId })
    if (!done) throw fail(409, paused ? 'They are paused already.' : 'They aren\'t paused.')
    // Never paused, or opened again, without its record
    await trace({ action: paused ? 'organiser.paused' : 'organiser.unpaused', category: 'organization', userId: by, subject: { type: 'organization', id: orgId } }, tx as never)
  })
  await emailAboutOrg(await ownersAndAdmins(orgId), paused ? 'Your organiser page is paused' : 'Your organiser page is open again', paused
    ? ['Nobody new can join your trips for now, and your page is closed. The people already in keep their plans.', '', 'Why:', reason, '', 'Reply to this email to talk to a person.']
    : ['Your page and your trips are open again.', '', reason, '', '{base}/organise'], { orgId, action: 'organiser.told' })
  return { paused }
}
