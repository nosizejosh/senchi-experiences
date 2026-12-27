import { and, asc, desc, eq, getTableColumns, gte, inArray, ne, sql } from 'drizzle-orm'
import { fieldArea, fieldAreaScout, fieldProspect, fieldVisit } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { distanceMetres } from '../../../booking/shared/utils/liveDay'
import { fieldsChanged } from '../../../activity/shared/utils/activity'
import { trace } from '../../../activity/server/utils/trace'
import { SCOUT_RULES, type ScoutRules } from '../../shared/utils/scoutRules'
import { areaFor, checkProspect, phoneTime, sameProspect, statusAfter, type ProspectInput, type ProspectStatus, type ProspectView, type ProspectVisit, type ScoutArea, type VisitOutcome } from '../../shared/utils/scouts'

/**
 * A scout's prospects and visits (#1102, D442). Every read and write here is
 * by organisation and scout, so another scout's prospect is "no such
 * prospect" whatever id is sent. Names, numbers and notes stay in these
 * tables: events hold ids and our own words.
 *
 * The settings are read before a transaction opens, never inside one: reading
 * them can take a second connection, and a phone sending five at once would
 * hold every one there is while waiting for another.
 */
type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]
interface Me { orgId: string, userId: string }

const refuse = (statusCode: number, statusMessage: string, data?: Record<string, unknown>) => createError({ statusCode, statusMessage, data })

/** The areas a scout works, closed ones too */
export async function areasOf(me: Me, db: Pick<Tx, 'select'> = getAdminDB()): Promise<ScoutArea[]> {
  const rows = await db.select({ id: fieldArea.id, name: fieldArea.name, lat: fieldArea.lat, lng: fieldArea.lng, radiusMetres: fieldArea.radiusMetres, closedAt: fieldArea.closedAt })
    .from(fieldAreaScout).innerJoin(fieldArea, eq(fieldArea.id, fieldAreaScout.areaId))
    .where(and(eq(fieldAreaScout.organizationId, me.orgId), eq(fieldAreaScout.userId, me.userId))).orderBy(asc(fieldArea.name))
  return rows.map(({ closedAt, ...a }) => ({ ...a, open: !closedAt }))
}

type Row = typeof fieldProspect.$inferSelect
const visitView = (v: typeof fieldVisit.$inferSelect): ProspectVisit => ({ id: v.id, outcome: v.outcome as VisitOutcome, note: v.note, visitedAt: v.visitedAt.toISOString() })
const view = (p: Row & { area: string }, visits: ProspectVisit[]): ProspectView => ({
  id: p.id, areaId: p.areaId, area: p.area, name: p.name, category: p.category as ProspectView['category'], lat: p.lat, lng: p.lng, contactName: p.contactName, contactPhone: p.contactPhone, note: p.note,
  status: p.status as ProspectStatus, version: p.version, foundAt: p.foundAt.toISOString(), updatedAt: p.updatedAt.toISOString(), visits
})

const withArea = { ...getTableColumns(fieldProspect), area: fieldArea.name }
const mine = (me: Me, id: string) => and(eq(fieldProspect.id, id), eq(fieldProspect.organizationId, me.orgId), eq(fieldProspect.scoutId, me.userId))

export async function prospectsOf(me: Me): Promise<ProspectView[]> {
  const db = getAdminDB()
  const rows = await db.select(withArea).from(fieldProspect).innerJoin(fieldArea, eq(fieldArea.id, fieldProspect.areaId)).where(and(eq(fieldProspect.organizationId, me.orgId), eq(fieldProspect.scoutId, me.userId))).orderBy(desc(fieldProspect.updatedAt), desc(fieldProspect.id))
  const visits = rows.length ? await db.select().from(fieldVisit).where(inArray(fieldVisit.prospectId, rows.map(r => r.id))).orderBy(desc(fieldVisit.visitedAt), desc(fieldVisit.id)) : []
  const byProspect = Map.groupBy(visits, v => v.prospectId)
  return rows.map(r => view(r, (byProspect.get(r.id) ?? []).map(visitView)))
}

async function one(me: Me, id: string, db: Pick<Tx, 'select'> = getAdminDB()): Promise<ProspectView> {
  const [p] = await db.select(withArea).from(fieldProspect).innerJoin(fieldArea, eq(fieldArea.id, fieldProspect.areaId)).where(mine(me, id)).limit(1)
  if (!p) throw refuse(404, 'No such prospect')
  return view(p, (await db.select().from(fieldVisit).where(eq(fieldVisit.prospectId, id)).orderBy(desc(fieldVisit.visitedAt), desc(fieldVisit.id))).map(visitView))
}
export const prospectOf = (me: Me, id: string) => one(me, id)

/**
 * Refuses a business that is there already: the same phone, this close. One
 * at a time for a phone, so two scouts at the same gate can't both win. Their
 * own is named so the app can open it; another scout's never is.
 */
async function refuseTwice(tx: Tx, me: Me, { duplicateMetres }: ScoutRules, p: { id: string, lat: number, lng: number, phone: string | null }) {
  if (!p.phone) return
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`field_prospect:${me.orgId}:${p.phone}`}))`)
  const same = await tx.select({ id: fieldProspect.id, name: fieldProspect.name, scoutId: fieldProspect.scoutId, lat: fieldProspect.lat, lng: fieldProspect.lng, phone: fieldProspect.contactPhone })
    .from(fieldProspect).where(and(eq(fieldProspect.organizationId, me.orgId), eq(fieldProspect.contactPhone, p.phone), ne(fieldProspect.id, p.id)))
  const found = same.find(s => sameProspect(p, s, duplicateMetres))
  if (!found) return
  if (found.scoutId === me.userId) throw refuse(409, `You already have this one: ${found.name}.`, { reason: 'duplicate', prospect: found.id })
  throw refuse(409, 'We already have this business, from another scout.', { reason: 'duplicate' })
}

/** The open area of theirs the pin is in; one for all, so an area closing meanwhile is seen */
async function areaOf(tx: Tx, me: Me, { edgeMetres }: ScoutRules, pin: { lat: number, lng: number }) {
  const areas = await areasOf(me, tx)
  const area = areaFor(pin, areas, edgeMetres)
  if (area) return area
  const closed = areaFor(pin, areas.map(a => ({ ...a, open: true })), edgeMetres)
  throw closed ? refuse(409, `${closed.name} is closed for now, so nothing new can be added there.`, { reason: 'area_closed' }) : refuse(409, 'That pin is outside your areas.', { reason: 'outside' })
}

/** A pin put right stays in the area it is filed under: closed or not, and when it only moves a little, though the area has since moved or they are off it */
async function staysIn(tx: Tx, me: Me, { edgeMetres }: ScoutRules, was: Row, to: { lat: number, lng: number }) {
  if (distanceMetres(was, to) <= edgeMetres) return true
  const [area] = await tx.select().from(fieldArea).where(and(eq(fieldArea.id, was.areaId), eq(fieldArea.organizationId, me.orgId))).limit(1)
  return !!area && distanceMetres(area, to) <= area.radiusMetres + edgeMetres
}

/** Adds one, or answers with it when this phone already sent it */
export async function addProspect(me: Me, input: ProspectInput & { id: string, foundAt?: string }): Promise<ProspectView> {
  const checked = checkProspect(input)
  if ('problem' in checked) throw refuse(422, checked.problem, { reason: 'check' })
  const f = checked.fields
  const rules = await rulesNow(SCOUT_RULES)
  return await getAdminDB().transaction(async (tx) => {
    // One at a time for a scout: the same prospect sent twice at once, and the day's count
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`field_scout:${me.userId}`}))`)
    const [sent] = await tx.select({ scoutId: fieldProspect.scoutId, organizationId: fieldProspect.organizationId }).from(fieldProspect).where(eq(fieldProspect.id, input.id)).limit(1)
    if (sent) {
      if (sent.scoutId !== me.userId || sent.organizationId !== me.orgId) throw refuse(409, 'That didn\'t save. Add it again.', { reason: 'id' })
      return await one(me, input.id, tx)
    }
    const today = new Date(new Date().toISOString().slice(0, 10))
    if (await tx.$count(fieldProspect, and(eq(fieldProspect.scoutId, me.userId), gte(fieldProspect.createdAt, today))) >= rules.prospectsADay) throw refuse(429, `That's ${rules.prospectsADay} prospects today, the most for one day. Send the rest tomorrow.`, { reason: 'day' })
    const area = await areaOf(tx, me, rules, f)
    await refuseTwice(tx, me, rules, { id: input.id, lat: f.lat, lng: f.lng, phone: f.contactPhone })
    await tx.insert(fieldProspect).values({ id: input.id, organizationId: me.orgId, areaId: area.id, scoutId: me.userId, ...f, foundAt: phoneTime(input.foundAt) ?? new Date() })
    await trace({ action: 'prospect.added', subject: { type: 'field_prospect', id: input.id }, userId: me.userId, facts: { area: area.id, category: f.category } }, tx)
    return await one(me, input.id, tx)
  })
}

/** Changes one. `version` is the copy the scout was looking at: an older one is refused with what it is now, never written over */
export async function changeProspect(me: Me, id: string, input: Partial<ProspectInput> & { version: number }): Promise<ProspectView> {
  const rules = await rulesNow(SCOUT_RULES)
  return await getAdminDB().transaction(async (tx) => {
    const [was] = await tx.select().from(fieldProspect).where(mine(me, id)).for('update').limit(1)
    if (!was) throw refuse(404, 'No such prospect')
    const { version: _seen, ...given } = input
    const checked = checkProspect({ ...was, ...given })
    if ('problem' in checked) throw refuse(422, checked.problem, { reason: 'check' })
    const f = checked.fields
    const change = fieldsChanged(was, { ...f }, Object.keys(f))
    // Nothing left to change: also a change sent again because its answer was lost, which isn't a conflict
    if (!change.length) return await one(me, id, tx)
    if (was.version !== input.version) throw refuse(409, 'This changed since you opened it.', { reason: 'changed', now: await one(me, id, tx) })
    const moved = was.lat !== f.lat || was.lng !== f.lng
    const areaId = moved && !(await staysIn(tx, me, rules, was, f)) ? (await areaOf(tx, me, rules, f)).id : was.areaId
    if (moved || was.contactPhone !== f.contactPhone) await refuseTwice(tx, me, rules, { id, lat: f.lat, lng: f.lng, phone: f.contactPhone })
    await tx.update(fieldProspect).set({ ...f, areaId, version: was.version + 1 }).where(eq(fieldProspect.id, id))
    // Which fields, never what they say: a pin is where somebody works
    await trace({ action: 'prospect.changed', subject: { type: 'field_prospect', id }, userId: me.userId, facts: { area: areaId }, change: change.map(c => ({ field: c.field, before: '-', after: '-' })) }, tx)
    return await one(me, id, tx)
  })
}

/** Logs a visit once, and moves the prospect on by what came of it */
export async function logVisit(me: Me, id: string, input: { id: string, outcome: VisitOutcome, note?: string | null, visitedAt?: string }): Promise<ProspectView> {
  return await getAdminDB().transaction(async (tx) => {
    const [p] = await tx.select().from(fieldProspect).where(mine(me, id)).for('update').limit(1)
    if (!p) throw refuse(404, 'No such prospect')
    const [sent] = await tx.select({ prospectId: fieldVisit.prospectId }).from(fieldVisit).where(eq(fieldVisit.id, input.id)).limit(1)
    if (sent) {
      if (sent.prospectId !== id) throw refuse(409, 'That didn\'t save. Log it again.', { reason: 'id' })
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
