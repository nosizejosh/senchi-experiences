import type { H3Event } from 'h3'
import { desc, eq, inArray, sql } from 'drizzle-orm'
import { platformSetting, settingChange, user as userTable, vehicle } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { settingStore } from '~~/server/utils/settingStore'
import { trace } from '../../../activity/server/utils/trace'
import { areaNames, AREAS_START, areasProblem, DEFAULT_VEHICLE_TYPES, typesProblem, type FleetAreas, type VehicleType } from '../../shared/utils/fleet'

/**
 * The two lists 82Brands keeps for cars for hire (#1118, D527, D528): the
 * types of vehicle, and each country's cities and regions. Saved as the taxes
 * are (D215): two-step sign-in (the route), a reason, the version read (409),
 * one save at a time, the history and the log.
 */
export const FLEET_LISTS = {
  types: { key: 'fleet.types', start: DEFAULT_VEHICLE_TYPES, problem: typesProblem, name: 'types of vehicle' },
  areas: { key: 'fleet.areas', start: AREAS_START, problem: areasProblem, name: 'areas' }
} as const
export type FleetList = keyof typeof FLEET_LISTS
interface Values { types: VehicleType[], areas: FleetAreas }
interface Kept<T> { value: T, updatedAt: string | null }
const store = settingStore<Kept<unknown>>(15_000)

export async function fleetList<K extends FleetList>(list: K, fresh = false): Promise<Kept<Values[K]>> {
  const l = FLEET_LISTS[list]
  return await store.get(l.key, async () => {
    const [row] = await getAdminDB().select().from(platformSetting).where(eq(platformSetting.key, l.key)).limit(1)
    // A stored list that fails its check counts as none, as a rule's does
    return { value: row && !l.problem(row.value) ? row.value : l.start, updatedAt: row ? row.updatedAt.toISOString() : null }
  }, fresh) as Kept<Values[K]>
}

const tidy = (s: string) => s.trim().replace(/\s+/g, ' ')
const byName = (a: string, b: string) => a.localeCompare(b, 'en')
function tidied<K extends FleetList>(list: K, value: Values[K]): Values[K] {
  if (list === 'types') return (value as VehicleType[]).map(t => ({ key: t.key, name: tidy(t.name), one: tidy(t.one), many: tidy(t.many), kind: t.kind })) as Values[K]
  return Object.fromEntries(Object.entries(value as FleetAreas).sort(([a], [b]) => byName(a, b)).map(([code, c]) => [code, { name: tidy(c.name), cities: c.cities.map(tidy).sort(byName), regions: c.regions.map(tidy).sort(byName) }])) as Values[K]
}

/** What a new list would take from under a car: a type some car is, or an area one is priced by */
async function stillUsed(db: Pick<ReturnType<typeof getAdminDB>, 'selectDistinct'>, list: FleetList, before: unknown, after: unknown): Promise<string[]> {
  if (list === 'types') {
    const gone = (before as VehicleType[]).filter(t => !(after as VehicleType[]).some(n => n.key === t.key))
    if (!gone.length) return []
    const keys = gone.map(t => t.key)
    const used = await db.selectDistinct({ type: vehicle.type, asked: sql<string | null>`${vehicle.asked}->>'type'` }).from(vehicle).where(sql`${vehicle.retiredAt} is null and (${inArray(vehicle.type, keys)} or ${vehicle.asked}->>'type' = any(${sql.param(keys)}::text[]))`)
    return gone.filter(t => used.some(u => u.type === t.key || u.asked === t.key)).map(t => t.name)
  }
  const all = (a: unknown) => new Set(Object.values(a as FleetAreas).flatMap(areaNames))
  const kept = all(after)
  const gone = [...all(before)].filter(a => !kept.has(a))
  if (!gone.length) return []
  const rows = await db.selectDistinct({ now: sql<string | null>`${vehicle.price}->>'area'`, asked: sql<string | null>`${vehicle.asked}->'price'->>'area'` }).from(vehicle).where(sql`${vehicle.retiredAt} is null`)
  return gone.filter(a => rows.some(r => r.now === a || r.asked === a))
}

export async function saveFleetList<K extends FleetList>(list: K, input: unknown, o: { userId: string, reason: string, basedOn: string | null }) {
  const l = FLEET_LISTS[list]
  const problem = l.problem(input)
  if (problem) throw createError({ statusCode: 422, statusMessage: problem })
  const next = tidied(list, input as Values[K])
  const reason = o.reason.trim()
  if (reason.length < 3 || reason.length > 300) throw createError({ statusCode: 400, statusMessage: 'Say why, in a few words (up to 300 characters).' })
  const out = await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`platform_setting:${l.key}`}))`)
    const [row] = await tx.select().from(platformSetting).where(eq(platformSetting.key, l.key)).limit(1)
    if ((row ? row.updatedAt.toISOString() : null) !== o.basedOn) throw createError({ statusCode: 409, statusMessage: `Someone saved the ${l.name} since you opened them. Open them again to see their change.` })
    const before = row && !l.problem(row.value) ? row.value : l.start
    if (JSON.stringify(tidied(list, before as Values[K])) === JSON.stringify(next)) throw createError({ statusCode: 400, statusMessage: 'Nothing changed.' })
    const used = await stillUsed(tx, list, before, next)
    if (used.length) throw createError({ statusCode: 409, statusMessage: `Still used by a car: ${used.join(', ')}. Its owner picks another first.` })
    const now = new Date()
    if (row) await tx.update(platformSetting).set({ value: next, updatedBy: o.userId, updatedAt: now }).where(eq(platformSetting.key, l.key))
    else await tx.insert(platformSetting).values({ key: l.key, value: next, updatedBy: o.userId, updatedAt: now })
    await tx.insert(settingChange).values({ key: l.key, before: row ? row.value : null, after: next, reason, changedBy: o.userId })
    return { value: next, updatedAt: now.toISOString() }
  })
  store.drop()
  await trace({ action: `fleet.${list}_changed`, userId: o.userId, subject: { type: 'platform_setting', id: l.key }, words: { reason } })
  return out
}

/** The changes, newest first, with who and why */
export async function fleetListHistory(list: FleetList) {
  const rows = await getAdminDB().select({ id: settingChange.id, reason: settingChange.reason, at: settingChange.createdAt, by: userTable.name })
    .from(settingChange).leftJoin(userTable, eq(userTable.id, settingChange.changedBy))
    .where(eq(settingChange.key, FLEET_LISTS[list].key)).orderBy(desc(settingChange.createdAt)).limit(20)
  return rows.map(r => ({ id: r.id, at: r.at.toISOString(), by: r.by ?? 'Someone', reason: r.reason }))
}

/** The list an address names, or 404 */
export function fleetListOf(event: H3Event): FleetList {
  const list = getRouterParam(event, 'list') ?? ''
  if (!Object.hasOwn(FLEET_LISTS, list)) throw createError({ statusCode: 404, statusMessage: 'No such list' })
  return list as FleetList
}
