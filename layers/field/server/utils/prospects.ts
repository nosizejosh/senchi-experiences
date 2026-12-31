import { and, asc, desc, eq, getTableColumns, gte, inArray, ne, sql } from 'drizzle-orm'
import { activityEvent, basePlace, fieldArea, fieldAreaScout, fieldPack, fieldPhoto, fieldProspect, fieldVisit } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { distanceMetres } from '../../../booking/shared/utils/liveDay'
import { trace } from '../../../activity/server/utils/trace'
import { BASE_RULES } from '../../shared/utils/baseRules'
import { SCOUT_RULES, type ScoutRules } from '../../shared/utils/scoutRules'
import { clashes, sameAnswer, type FieldPhotoView, type PackView } from '../../shared/utils/packs'
import { atlasCategories, atlasSettings, settleProspect } from './atlas'
import { checksFor } from './verifyRead'
import { areaFor, checkProspect, phoneTime, sameProspect, statusAfter, type ProspectInput, type ProspectStatus, type ProspectView, type ProspectVisit, type ScoutArea, type VisitOutcome } from '../../shared/utils/scouts'

/**
 * A scout's prospects and visits (#1102, D442). Every read and write here is
 * by organisation and scout, so another scout's prospect is a 404
 * whatever id is sent. Names, numbers and notes stay in these
 * tables: events hold ids and our own words.
 *
 * The settings are read before a transaction opens, never inside one: reading
 * them can take a second connection, and a phone sending five at once would
 * hold every one there is while waiting for another.
 */
export type FieldTx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]
export interface ScoutMe { orgId: string, userId: string }

export const scoutRefusal = (statusCode: number, statusMessage: string, data?: Record<string, unknown>) => createError({ statusCode, statusMessage, data })

const cleared = async (me: ScoutMe, id: string, db: Pick<FieldTx, 'select'>) => (await db.select({ id: activityEvent.id }).from(activityEvent)
  .where(and(eq(activityEvent.organizationId, me.orgId), eq(activityEvent.action, 'prospect.cleared'), eq(activityEvent.subjectId, id.toLowerCase()))).limit(1)).length > 0
/** Not theirs, or never there. One that was cleared (#1139) says so: the phone then drops what it still holds about it */
export const noProspect = async (me: ScoutMe, id: string, db: Pick<FieldTx, 'select'>) => scoutRefusal(404, 'We don\'t have this business any more.', await cleared(me, id, db) ? { reason: 'cleared' } : undefined)

/** The areas a scout works, closed ones too */
export async function areasOf(me: ScoutMe, db: Pick<FieldTx, 'select'> = getAdminDB()): Promise<ScoutArea[]> {
  const rows = await db.select({ id: fieldArea.id, name: fieldArea.name, lat: fieldArea.lat, lng: fieldArea.lng, radiusMetres: fieldArea.radiusMetres, closedAt: fieldArea.closedAt })
    .from(fieldAreaScout).innerJoin(fieldArea, eq(fieldArea.id, fieldAreaScout.areaId))
    .where(and(eq(fieldAreaScout.organizationId, me.orgId), eq(fieldAreaScout.userId, me.userId))).orderBy(asc(fieldArea.name))
  return rows.map(({ closedAt, ...a }) => ({ ...a, open: !closedAt }))
}

type Row = typeof fieldProspect.$inferSelect
const visitView = (v: typeof fieldVisit.$inferSelect): ProspectVisit => ({ id: v.id, outcome: v.outcome as VisitOutcome, note: v.note, visitedAt: v.visitedAt.toISOString() })
export const packView = (p: typeof fieldPack.$inferSelect): PackView => ({
  kind: p.kind as PackView['kind'], bookingMode: p.bookingMode as PackView['bookingMode'], outing: p.outing as PackView['outing'], rates: p.rates, included: p.included, days: p.days, places: p.places, noticeHours: p.noticeHours,
  meeting: p.meetingLat != null && p.meetingLng != null ? { lat: p.meetingLat, lng: p.meetingLng } : null, meetingNote: p.meetingNote, words: p.words, status: p.status as PackView['status'], submittedAt: p.submittedAt?.toISOString() ?? null
})

/** The visits, pack and photos of these prospects, and where each pack stands with us, each by its prospect */
export async function prospectRest(ids: string[], db: Pick<FieldTx, 'select'> = getAdminDB()) {
  const visits = ids.length ? await db.select().from(fieldVisit).where(inArray(fieldVisit.prospectId, ids)).orderBy(desc(fieldVisit.visitedAt), desc(fieldVisit.id)) : []
  const packs = ids.length ? await db.select().from(fieldPack).where(inArray(fieldPack.prospectId, ids)) : []
  const photos = ids.length ? await db.select().from(fieldPhoto).where(inArray(fieldPhoto.prospectId, ids)).orderBy(asc(fieldPhoto.createdAt), asc(fieldPhoto.id)) : []
  const checks = await checksFor(ids, db)
  const [v, k, f] = [Map.groupBy(visits, x => x.prospectId), new Map(packs.map(x => [x.prospectId, packView(x)])), Map.groupBy(photos, x => x.prospectId)]
  return (id: string) => ({ visits: (v.get(id) ?? []).map(visitView), pack: k.get(id) ?? null, photos: (f.get(id) ?? []).map((x): FieldPhotoView => ({ id: x.id, kind: x.kind as FieldPhotoView['kind'], takenBy: x.takenBy })), check: checks.get(id) ?? null })
}
const view = (p: Row & { area: string }, rest: ReturnType<Awaited<ReturnType<typeof prospectRest>>>): ProspectView => ({
  id: p.id, areaId: p.areaId, area: p.area, name: p.name, category: p.category as ProspectView['category'], lat: p.lat, lng: p.lng, contactName: p.contactName, contactPhone: p.contactPhone, note: p.note,
  status: p.status as ProspectStatus, version: p.version, foundAt: p.foundAt.toISOString(), updatedAt: p.updatedAt.toISOString(), ...rest
})

const withArea = { ...getTableColumns(fieldProspect), area: fieldArea.name }
export const ownProspect = (me: ScoutMe, id: string) => and(eq(fieldProspect.id, id), eq(fieldProspect.organizationId, me.orgId), eq(fieldProspect.scoutId, me.userId))

export async function prospectsOf(me: ScoutMe): Promise<ProspectView[]> {
  const db = getAdminDB()
  const rows = await db.select(withArea).from(fieldProspect).innerJoin(fieldArea, eq(fieldArea.id, fieldProspect.areaId)).where(and(eq(fieldProspect.organizationId, me.orgId), eq(fieldProspect.scoutId, me.userId))).orderBy(desc(fieldProspect.updatedAt), desc(fieldProspect.id))
  const of = await prospectRest(rows.map(r => r.id))
  return rows.map(r => view(r, of(r.id)))
}

export async function oneProspect(me: ScoutMe, id: string, db: Pick<FieldTx, 'select'> = getAdminDB()): Promise<ProspectView> {
  const [p] = await db.select(withArea).from(fieldProspect).innerJoin(fieldArea, eq(fieldArea.id, fieldProspect.areaId)).where(ownProspect(me, id)).limit(1)
  if (!p) throw await noProspect(me, id, db)
  return view(p, (await prospectRest([id], db))(id))
}
const one = oneProspect
export const prospectOf = (me: ScoutMe, id: string) => one(me, id)

/**
 * Refuses a business that is there already: the same phone, this close. One
 * at a time for a phone, so two scouts at the same gate can't both win. Their
 * own is named so the app can open it; another scout's never is.
 */
async function refuseTwice(tx: FieldTx, me: ScoutMe, { duplicateMetres }: ScoutRules, p: { id: string, lat: number, lng: number, phone: string | null }) {
  if (!p.phone) return
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`field_prospect:${me.orgId}:${p.phone}`}))`)
  const same = await tx.select({ id: fieldProspect.id, name: fieldProspect.name, scoutId: fieldProspect.scoutId, lat: fieldProspect.lat, lng: fieldProspect.lng, phone: fieldProspect.contactPhone })
    .from(fieldProspect).where(and(eq(fieldProspect.organizationId, me.orgId), eq(fieldProspect.contactPhone, p.phone), ne(fieldProspect.id, p.id)))
  const found = same.find(s => sameProspect(p, s, duplicateMetres))
  if (!found) return
  if (found.scoutId === me.userId) throw scoutRefusal(409, `You already have this one: ${found.name}.`, { reason: 'duplicate', prospect: found.id })
  throw scoutRefusal(409, 'We already have this business, from another scout.', { reason: 'duplicate' })
}

/** The open area of theirs the pin is in; one for all, so an area closing meanwhile is seen */
async function areaOf(tx: FieldTx, me: ScoutMe, { edgeMetres }: ScoutRules, pin: { lat: number, lng: number }) {
  const areas = await areasOf(me, tx)
  const area = areaFor(pin, areas, edgeMetres)
  if (area) return area
  const closed = areaFor(pin, areas.map(a => ({ ...a, open: true })), edgeMetres)
  throw closed ? scoutRefusal(409, `${closed.name} is closed for now, so nothing new can be added there.`, { reason: 'area_closed' }) : scoutRefusal(409, 'That pin is outside your areas.', { reason: 'outside' })
}

/** A pin put right stays in the area it is filed under: closed or not, and when it only moves a little, though the area has since moved or they are off it */
async function staysIn(tx: FieldTx, me: ScoutMe, { edgeMetres }: ScoutRules, was: Row, to: { lat: number, lng: number }) {
  if (distanceMetres(was, to) <= edgeMetres) return true
  const [area] = await tx.select().from(fieldArea).where(and(eq(fieldArea.id, was.areaId), eq(fieldArea.organizationId, me.orgId))).limit(1)
  return !!area && distanceMetres(area, to) <= area.radiusMetres + edgeMetres
}

/**
 * The starter place it was started from (#1306, D482), to point at. Null, and
 * never a refusal, when the row is gone, it is too far off to be this one, or
 * somebody's prospect points at it already: what the scout found stands by
 * itself, and whether it is one business is for the phone number and the
 * atlas to say, as ever.
 */
async function startedFrom(tx: FieldTx, me: ScoutMe, id: string | null | undefined, pin: { lat: number, lng: number }, farMetres: number): Promise<string | null> {
  if (!id) return null
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`field_base:${me.orgId}:${id}`}))`)
  const [row] = await tx.select({ id: basePlace.id, lat: basePlace.lat, lng: basePlace.lng }).from(basePlace).where(eq(basePlace.id, id)).limit(1)
  if (!row || distanceMetres(row, pin) > farMetres) return null
  return await tx.$count(fieldProspect, and(eq(fieldProspect.basePlaceId, id), eq(fieldProspect.organizationId, me.orgId))) ? null : row.id
}

/** Adds one, or answers with it when this phone already sent it */
export async function addProspect(me: ScoutMe, input: ProspectInput & { id: string, foundAt?: string, basePlace?: string | null }): Promise<ProspectView> {
  const checked = checkProspect(input, await atlasCategories())
  if ('problem' in checked) throw scoutRefusal(422, checked.problem, { reason: 'check' })
  const f = checked.fields
  const rules = await rulesNow(SCOUT_RULES)
  const { farMetres } = await rulesNow(BASE_RULES)
  const atlas = await atlasSettings()
  return await getAdminDB().transaction(async (tx) => {
    // One at a time for a scout: the same prospect sent twice at once, and the day's count
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`field_scout:${me.userId}`}))`)
    const [sent] = await tx.select({ scoutId: fieldProspect.scoutId, organizationId: fieldProspect.organizationId }).from(fieldProspect).where(eq(fieldProspect.id, input.id)).limit(1)
    if (sent) {
      if (sent.scoutId !== me.userId || sent.organizationId !== me.orgId) throw scoutRefusal(409, 'That didn\'t save. Add it again.', { reason: 'id' })
      return await one(me, input.id, tx)
    }
    // Sent before, its answer lost, and cleared since: sending it again doesn't bring it back
    if (await cleared(me, input.id, tx)) throw await noProspect(me, input.id, tx)
    const today = new Date(new Date().toISOString().slice(0, 10))
    if (await tx.$count(fieldProspect, and(eq(fieldProspect.scoutId, me.userId), gte(fieldProspect.createdAt, today))) >= rules.prospectsADay) throw scoutRefusal(429, `That's ${rules.prospectsADay} prospects today, the most for one day. Send the rest tomorrow.`, { reason: 'day' })
    const area = await areaOf(tx, me, rules, f)
    const basePlaceId = await startedFrom(tx, me, input.basePlace, f, farMetres)
    await refuseTwice(tx, me, rules, { id: input.id, lat: f.lat, lng: f.lng, phone: f.contactPhone })
    await tx.insert(fieldProspect).values({ id: input.id, organizationId: me.orgId, areaId: area.id, scoutId: me.userId, ...f, basePlaceId, foundAt: phoneTime(input.foundAt) ?? new Date() })
    await trace({ action: 'prospect.added', subject: { type: 'field_prospect', id: input.id }, userId: me.userId, facts: { area: area.id, category: f.category } }, tx)
    // It is in the atlas by now (#1109): merged there when we had heard of it already, which the scout isn't told
    await settleProspect(tx, me.orgId, input.id, me.userId, atlas)
    return await one(me, input.id, tx)
  })
}

/**
 * Changes one. `was` is what the phone showed for the answers it changes: one
 * that is something else now is refused with what it is, never written over
 * (D443). Other answers, and visits logged meanwhile, are no clash.
 */
export async function changeProspect(me: ScoutMe, id: string, change: Partial<ProspectInput>, was: Partial<ProspectInput>): Promise<ProspectView> {
  const rules = await rulesNow(SCOUT_RULES)
  const [categories, atlas] = [await atlasCategories(), await atlasSettings()]
  return await getAdminDB().transaction(async (tx) => {
    const [now] = await tx.select().from(fieldProspect).where(ownProspect(me, id)).for('update').limit(1)
    if (!now) throw await noProspect(me, id, tx)
    const checked = checkProspect({ ...now, ...change }, categories)
    if ('problem' in checked) throw scoutRefusal(422, checked.problem, { reason: 'check' })
    const f = checked.fields
    const changed = (Object.keys(f) as Array<keyof typeof f>).filter(k => !sameAnswer(now[k], f[k]))
    // Nothing left to change: also a change sent again because its answer was lost
    if (!changed.length) return await one(me, id, tx)
    const clash = clashes(now, Object.fromEntries(changed.map(k => [k, f[k]])), was as Record<string, unknown>)
    if (clash.length) throw scoutRefusal(409, 'This changed since you opened it.', { reason: 'changed', now: Object.fromEntries(clash.map(k => [k, now[k as keyof typeof f]])) })
    const moved = now.lat !== f.lat || now.lng !== f.lng
    const areaId = moved && !(await staysIn(tx, me, rules, now, f)) ? (await areaOf(tx, me, rules, f)).id : now.areaId
    if (moved || now.contactPhone !== f.contactPhone) await refuseTwice(tx, me, rules, { id, lat: f.lat, lng: f.lng, phone: f.contactPhone })
    await tx.update(fieldProspect).set({ ...f, areaId, version: now.version + 1 }).where(eq(fieldProspect.id, id))
    // Which fields, never what they say: a pin is where somebody works
    await trace({ action: 'prospect.changed', subject: { type: 'field_prospect', id }, userId: me.userId, facts: { area: areaId }, change: changed.map(field => ({ field, before: '-', after: '-' })) }, tx)
    if (changed.some(k => k !== 'note' && k !== 'contactName')) await settleProspect(tx, me.orgId, id, me.userId, atlas, true)
    return await one(me, id, tx)
  })
}

/** Logs a visit once, and moves the prospect on by what came of it */
export async function logVisit(me: ScoutMe, id: string, input: { id: string, outcome: VisitOutcome, note?: string | null, visitedAt?: string }): Promise<ProspectView> {
  return await getAdminDB().transaction(async (tx) => {
    const [p] = await tx.select().from(fieldProspect).where(ownProspect(me, id)).for('update').limit(1)
    if (!p) throw await noProspect(me, id, tx)
    const [sent] = await tx.select({ prospectId: fieldVisit.prospectId }).from(fieldVisit).where(eq(fieldVisit.id, input.id)).limit(1)
    if (sent) {
      if (sent.prospectId !== id) throw scoutRefusal(409, 'That didn\'t save. Log it again.', { reason: 'id' })
      return await one(me, id, tx)
    }
    const visitedAt = phoneTime(input.visitedAt) ?? new Date()
    await tx.insert(fieldVisit).values({ id: input.id, organizationId: me.orgId, prospectId: id, scoutId: me.userId, outcome: input.outcome, note: input.note?.trim() || null, visitedAt })
    // The status is what the visits say, in the order they were made: one sent late takes its own place, and neither undoes a newer answer nor is lost to a newer "nobody there"
    const made = await tx.select({ outcome: fieldVisit.outcome }).from(fieldVisit).where(eq(fieldVisit.prospectId, id)).orderBy(asc(fieldVisit.visitedAt), asc(fieldVisit.createdAt), asc(fieldVisit.id))
    const status = made.reduce<ProspectStatus>((s, v) => statusAfter(s, v.outcome as VisitOutcome), 'found')
    await tx.update(fieldProspect).set({ status, version: p.version + 1 }).where(eq(fieldProspect.id, id))
    await trace({ action: 'prospect.visited', subject: { type: 'field_prospect', id }, userId: me.userId, facts: { outcome: input.outcome, from: p.status, to: status } }, tx)
    return await one(me, id, tx)
  })
}
