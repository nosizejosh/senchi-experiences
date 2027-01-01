import { and, asc, desc, eq, gt, ilike, inArray, isNotNull, or, sql, type SQL } from 'drizzle-orm'
import { fieldArea, fieldAreaScout, fieldPack, fieldPhoto, fieldProspect, fieldVisit, invitation, member, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { isScoutRole, isTeamRole } from '~~/server/utils/permissions'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { normalisePhone } from '../../../themes/shared/utils/contact'
import { fieldsChanged } from '../../../activity/shared/utils/activity'
import { AREA_LIMITS, isPin, type ProspectCategory, type ProspectStatus, type ProspectVisit } from '../../shared/utils/scouts'
import { PACK_RULES } from '../../shared/utils/packRules'
import type { FieldPhotoView, PackView } from '../../shared/utils/packs'
import type { ScoutCheck } from '../../shared/utils/verify'
import { atlasCategories } from './atlas'
import { prospectRest } from './prospects'
import { checksHeld, papersHeld } from './verifyRead'
import { keptDays, prospectLast } from './prospectClear'
import { platformOrg } from './scoutAccess'

/** System → Scouts (#1102, D441, D442): the areas, who scouts them, who is invited, and every prospect. Sys-admins only: the routes check */
export interface OfficeArea { id: string, name: string, lat: number, lng: number, radiusMetres: number, open: boolean, scouts: string[], prospects: number }
export interface OfficeScout { id: string, name: string, email: string, prospects: number, lastVisit: string | null }
export interface OfficeProspect { id: string, name: string, category: ProspectCategory, area: string, scout: string | null, status: ProspectStatus, /** Whether there is one: it is shown by a tap that is written down (D455) */ hasContact: boolean, note: string | null, visits: ProspectVisit[], pack: PackView | null, photos: FieldPhotoView[], check: ScoutCheck | null, lat: number, lng: number, foundAt: string, keptUntil: string }

const PROSPECTS_SHOWN = 200

/** Prospects with everything about them, packs sent to us first and then the newest */
/** The person's own copy (Guests and data) carries the contact itself; the office never does (D455) */
type HeldProspect = OfficeProspect & { contactName: string | null, contactPhone: string | null }

const withoutContact = ({ contactName: _n, contactPhone: _p, ...p }: HeldProspect): OfficeProspect => p

async function officeProspects(orgId: string, only?: SQL): Promise<HeldProspect[]> {
  const db = getAdminDB()
  const rows = await db.select({ p: fieldProspect, area: fieldArea.name, scout: user.name, last: prospectLast }).from(fieldProspect).innerJoin(fieldArea, eq(fieldArea.id, fieldProspect.areaId)).leftJoin(user, eq(user.id, fieldProspect.scoutId)).leftJoin(fieldPack, eq(fieldPack.prospectId, fieldProspect.id))
    .where(and(eq(fieldProspect.organizationId, orgId), only)).orderBy(sql`coalesce(${fieldPack.status} = 'submitted', false) desc`, desc(fieldProspect.createdAt), desc(fieldProspect.id)).limit(PROSPECTS_SHOWN)
  const [of, keptUntil] = [await prospectRest(rows.map(x => x.p.id), db), await keptDays()]
  return rows.map(({ p, area, scout, last }) => ({
    id: p.id, name: p.name, category: p.category as ProspectCategory, area, scout, status: p.status as ProspectStatus, hasContact: !!(p.contactName || p.contactPhone), contactName: p.contactName, contactPhone: p.contactPhone, note: p.note,
    ...of(p.id), lat: p.lat, lng: p.lng, foundAt: p.foundAt.toISOString(), keptUntil: keptUntil({ status: p.status, createdAt: p.createdAt, last })
  }))
}

/** By a phone number, however it is typed, or part of a name. Older ones than the page shows too */
export async function findProspects(q: string): Promise<OfficeProspect[]> {
  const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`
  const phone = normalisePhone(q)
  return (await officeProspects((await platformOrg()).id, or(ilike(fieldProspect.name, like), ilike(fieldProspect.contactName, like), phone ? eq(fieldProspect.contactPhone, phone) : undefined))).map(withoutContact)
}


/** What we hold about the businesses with this number, for the person's own copy (Guests and data): the scout's words as they are, never who the scout was */
export async function prospectsHeld(phone: string) {
  const db = getAdminDB()
  return await Promise.all((await officeProspects((await platformOrg()).id, eq(fieldProspect.contactPhone, phone))).map(async ({ id, scout: _s, photos, visits, check: _c, ...p }) => ({ ...p, checks: await checksHeld(id, db), papers: await papersHeld(id, db), visits: visits.map(({ id: _v, ...v }) => v), photos: photos.map(({ id: _x, ...x }) => x) })))
}

export async function scoutOffice() {
  const org = await platformOrg()
  const db = getAdminDB()
  const [areas, links, members, invited, counts, lastVisits, prospects] = await Promise.all([
    db.select().from(fieldArea).where(eq(fieldArea.organizationId, org.id)).orderBy(asc(fieldArea.name)),
    db.select({ areaId: fieldAreaScout.areaId, userId: fieldAreaScout.userId }).from(fieldAreaScout).where(eq(fieldAreaScout.organizationId, org.id)),
    db.select({ id: user.id, name: user.name, email: user.email, role: member.role }).from(member).innerJoin(user, eq(user.id, member.userId)).where(eq(member.organizationId, org.id)).orderBy(asc(user.name)),
    db.select({ id: invitation.id, email: invitation.email, role: invitation.role, expiresAt: invitation.expiresAt }).from(invitation).where(and(eq(invitation.organizationId, org.id), eq(invitation.status, 'pending'), gt(invitation.expiresAt, new Date()))),
    db.select({ areaId: fieldProspect.areaId, scoutId: fieldProspect.scoutId, n: sql<number>`count(*)::int` }).from(fieldProspect).where(eq(fieldProspect.organizationId, org.id)).groupBy(fieldProspect.areaId, fieldProspect.scoutId),
    db.select({ scoutId: fieldVisit.scoutId, last: sql<string>`max(${fieldVisit.visitedAt})` }).from(fieldVisit).where(eq(fieldVisit.organizationId, org.id)).groupBy(fieldVisit.scoutId),
    officeProspects(org.id).then(all => all.map(withoutContact))
  ])
  const total = (keep: (c: typeof counts[number]) => boolean) => counts.filter(keep).reduce((n, c) => n + c.n, 0)
  const scouts: OfficeScout[] = members.filter(m => isScoutRole(m.role)).map((m) => {
    const last = lastVisits.find(v => v.scoutId === m.id)?.last
    return { id: m.id, name: m.name, email: m.email, prospects: total(c => c.scoutId === m.id), lastVisit: last ? new Date(last).toISOString() : null }
  })
  const known = new Set(scouts.map(s => s.id))
  return {
    areas: areas.map((a): OfficeArea => ({ id: a.id, name: a.name, lat: a.lat, lng: a.lng, radiusMetres: a.radiusMetres, open: !a.closedAt, scouts: links.filter(l => l.areaId === a.id && known.has(l.userId)).map(l => l.userId), prospects: total(c => c.areaId === a.id) })),
    scouts,
    invited: invited.filter(i => isScoutRole(i.role)).map(i => ({ id: i.id, email: i.email, until: i.expiresAt.toISOString() })),
    prospects,
    prospectsInAll: total(() => true),
    packRules: await rulesNow(PACK_RULES),
    categories: await atlasCategories(db)
  }
}

/** Who to ask for at a prospect, once it is written down who looked (#1109, D455): no line, no contact */
export async function prospectContact(by: string, id: string) {
  const org = await platformOrg()
  const [p] = await getAdminDB().select({ contactName: fieldProspect.contactName, contactPhone: fieldProspect.contactPhone }).from(fieldProspect).where(and(eq(fieldProspect.id, id), eq(fieldProspect.organizationId, org.id))).limit(1)
  if (!p) throw createError({ statusCode: 404, statusMessage: 'No such prospect' })
  if (!await trace({ action: 'prospect.contact_opened', subject: { type: 'field_prospect', id }, userId: by })) throw createError({ statusCode: 503, statusMessage: 'That couldn\'t be written down, so it isn\'t shown. Try again.' })
  return p
}

/** Any prospect's photo of the platform organisation's */
export async function officePhoto(id: string) {
  const org = await platformOrg()
  const [row] = await getAdminDB().select({ id: fieldPhoto.id, organizationId: fieldPhoto.organizationId, prospectId: fieldPhoto.prospectId }).from(fieldPhoto).where(and(eq(fieldPhoto.id, id), eq(fieldPhoto.organizationId, org.id))).limit(1)
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Photo not found' })
  return row
}

export interface AreaInput { name: string, lat: number, lng: number, radiusMetres: number }
function checkArea(a: AreaInput): AreaInput {
  const name = a.name.replace(/\s+/g, ' ').trim()
  const wrong = name.length < 2 || name.length > AREA_LIMITS.name ? `Give the area a name of 2 to ${AREA_LIMITS.name} characters.`
    : !isPin(a) ? 'Set the area\'s pin: a latitude and a longitude.'
      : !Number.isInteger(a.radiusMetres) || a.radiusMetres < AREA_LIMITS.radiusMin || a.radiusMetres > AREA_LIMITS.radiusMax ? 'The radius is from 0.1 to 100 km.' : null
  if (wrong) throw createError({ statusCode: 422, statusMessage: wrong })
  return { name, lat: a.lat, lng: a.lng, radiusMetres: a.radiusMetres }
}
const taken = (err: unknown): never => {
  const e = err as { code?: string, cause?: { code?: string } }
  if ((e.cause?.code ?? e.code) === '23505') throw createError({ statusCode: 409, statusMessage: 'There is already an area with that name.' })
  throw err
}

export async function openArea(by: string, input: AreaInput) {
  const org = await platformOrg()
  const a = checkArea(input)
  return await getAdminDB().transaction(async (tx) => {
    const [row] = await tx.insert(fieldArea).values({ ...a, organizationId: org.id, createdBy: by }).returning({ id: fieldArea.id })
    await trace({ action: 'field_area.opened', subject: { type: 'field_area', id: row!.id }, userId: by, facts: { metres: Math.min(a.radiusMetres, 99_999) } }, tx)
    return { id: row!.id }
  }).catch(taken)
}

/** Changes an area, closes it or opens it again. Its prospects stay where they are */
export async function changeArea(by: string, id: string, input: Partial<AreaInput> & { open?: boolean }) {
  const org = await platformOrg()
  return await getAdminDB().transaction(async (tx) => {
    const [was] = await tx.select().from(fieldArea).where(and(eq(fieldArea.id, id), eq(fieldArea.organizationId, org.id))).for('update').limit(1)
    if (!was) throw createError({ statusCode: 404, statusMessage: 'No such area' })
    const { open, ...given } = input
    const a = checkArea({ ...was, ...given })
    const change = fieldsChanged(was, { ...a }, Object.keys(a))
    const turned = open !== undefined && open === !!was.closedAt
    if (!change.length && !turned) return { ok: true }
    await tx.update(fieldArea).set({ ...a, ...(turned ? { closedAt: open ? null : new Date() } : {}) }).where(eq(fieldArea.id, id))
    if (change.length) await trace({ action: 'field_area.changed', subject: { type: 'field_area', id }, userId: by, change }, tx)
    if (turned) await trace({ action: open ? 'field_area.reopened' : 'field_area.closed', subject: { type: 'field_area', id }, userId: by }, tx)
    return { ok: true }
  }).catch(taken)
}

/** Who works an area: the whole list, each a scout of ours */
export async function setAreaScouts(by: string, id: string, userIds: string[]) {
  const org = await platformOrg()
  const wanted = [...new Set(userIds)]
  return await getAdminDB().transaction(async (tx) => {
    const [area] = await tx.select({ id: fieldArea.id }).from(fieldArea).where(and(eq(fieldArea.id, id), eq(fieldArea.organizationId, org.id))).for('update').limit(1)
    if (!area) throw createError({ statusCode: 404, statusMessage: 'No such area' })
    const found = wanted.length ? await tx.select({ id: member.userId, role: member.role }).from(member).where(and(eq(member.organizationId, org.id), inArray(member.userId, wanted))) : []
    if (found.filter(m => isScoutRole(m.role)).length !== wanted.length) throw createError({ statusCode: 422, statusMessage: 'Someone on that list isn\'t a scout any more. Refresh and try again.' })
    await tx.delete(fieldAreaScout).where(eq(fieldAreaScout.areaId, id))
    if (wanted.length) await tx.insert(fieldAreaScout).values(wanted.map(userId => ({ areaId: id, organizationId: org.id, userId })))
    await trace({ action: 'field_area.scouts_set', subject: { type: 'field_area', id }, userId: by, facts: { items: wanted.length } }, tx)
    return { ok: true }
  })
}

/** Ends someone's scouting at once. Their prospects stay, with their name on them */
export async function removeScout(by: string, userId: string) {
  const org = await platformOrg()
  return await getAdminDB().transaction(async (tx) => {
    const [m] = await tx.select({ id: member.id, role: member.role }).from(member).where(and(eq(member.organizationId, org.id), eq(member.userId, userId), isNotNull(member.role))).for('update').limit(1)
    if (!m || !isScoutRole(m.role)) throw createError({ statusCode: 404, statusMessage: 'No such scout' })
    // Someone who is on the team too is taken off in Settings → Members, not from here
    if (isTeamRole(m.role)) throw createError({ statusCode: 409, statusMessage: 'This person is on the team as well. Change their role in Settings → Members.' })
    await tx.delete(fieldAreaScout).where(and(eq(fieldAreaScout.organizationId, org.id), eq(fieldAreaScout.userId, userId)))
    await tx.delete(member).where(eq(member.id, m.id))
    await trace({ action: 'team.left', subject: { type: 'organization', id: org.id }, userId: by, facts: { role: 'scout', person: userId } }, tx)
    return { ok: true }
  })
}
