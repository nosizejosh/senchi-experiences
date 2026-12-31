import { and, asc, between, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, sql } from 'drizzle-orm'
import { fieldArea, ourPlace, starterPlace, starterRun, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { distanceMetres } from '../../../booking/shared/utils/liveDay'
import { nearestTown } from '../../../catalogue/app/lib/ghanaTowns'
import { SCOUT_RULES } from '../../shared/utils/scoutRules'
import { phoneTime, type ScoutArea } from '../../shared/utils/scouts'
import { checkPlace, PLACE_USES, samePlace, type GoneWhy, type OurPlaceView, type PlaceInput, type PlaceUse, type StarterView } from '../../shared/utils/starter'
import { shownUses, STARTER_RULES } from '../../shared/utils/starterRules'
import { areasOf, scoutAreaOf, scoutRefusal, type FieldTx, type ScoutMe } from './prospects'
import { platformOrg } from './scoutAccess'
import { inReach, notCopied, settleStarter } from './starterSettle'

/**
 * Starter places and ours (#1306, D482, D483). A starter place is read by a
 * scout on an area it is in, and by System → Starter places as counts; never
 * by anything a guest can reach (`tests/unit/field/starter-private.test.ts`).
 * Ours are public by `provenPlaces()`: a name, what it is and a pin.
 */
const lockPlaces = (tx: FieldTx, orgId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`our_place:${orgId}`}))`)
const OURS_MOST = 1000

const ourView = (p: typeof ourPlace.$inferSelect): OurPlaceView => ({ id: p.id, use: p.use as PlaceUse, name: p.name, lat: p.lat, lng: p.lng, areaId: p.areaId, provedAt: p.provedAt.toISOString() })

/** A square round an area, for the index; the distance is worked out after */
function around(a: { lat: number, lng: number }, metres: number) {
  const up = metres / 111_000
  const across = metres / (111_000 * Math.cos(a.lat * Math.PI / 180))
  return and(between(starterPlace.lat, a.lat - up, a.lat + up), between(starterPlace.lng, a.lng - across, a.lng + across))
}

/** What a scout's phone gets: the starter places in their open areas, those nearest the middle first, and ours in every area of theirs */
export async function placesToCheck(me: ScoutMe): Promise<{ starter: StarterView[], ours: OurPlaceView[], farMetres: number }> {
  const [rules, areas] = await Promise.all([rulesNow(STARTER_RULES), areasOf(me)])
  const db = getAdminDB()
  const uses = shownUses(rules)
  const starter = new Map<string, StarterView>()
  for (const a of uses.length ? areas.filter(x => x.open) : []) {
    const rows = await db.select().from(starterPlace).where(and(isNull(starterPlace.outcome), inArray(starterPlace.use, uses), around(a, a.radiusMetres)))
    const near = rows.map(r => ({ id: r.id, use: r.use as PlaceUse, what: r.what!, name: r.name!, lat: r.lat!, lng: r.lng!, town: r.town, areaId: a.id })).map(r => ({ r, d: distanceMetres(a, r) }))
      .filter(x => x.d <= a.radiusMetres).sort((x, y) => x.d - y.d).slice(0, Number(rules.perArea))
    for (const { r } of near) if (!starter.has(r.id)) starter.set(r.id, r)
  }
  const ours = areas.length ? await db.select().from(ourPlace).where(and(eq(ourPlace.organizationId, me.orgId), isNull(ourPlace.offAt), inArray(ourPlace.areaId, areas.map((a: ScoutArea) => a.id)))).orderBy(desc(ourPlace.provedAt)).limit(OURS_MOST) : []
  return { starter: [...starter.values()], ours: ours.map(ourView), farMetres: Number(rules.farMetres) }
}

const problemOf = (p: PlaceInput) => {
  const c = checkPlace(p)
  if ('problem' in c) throw scoutRefusal(422, c.problem, { reason: 'check' })
  return c.fields
}
const alreadyOurs = (name: string) => scoutRefusal(409, `We already have ${name} on our map, right there.`, { reason: 'have_it' })
async function twinOf(tx: FieldTx, orgId: string, id: string, f: ReturnType<typeof problemOf>, metres: number) {
  const same = await tx.select().from(ourPlace)
    .where(and(eq(ourPlace.organizationId, orgId), eq(ourPlace.use, f.use), isNull(ourPlace.offAt), ne(ourPlace.id, id)))
  return same.find(s => samePlace(s, f, metres)) ?? null
}
async function refuseTwin(...given: Parameters<typeof twinOf>) {
  const twin = await twinOf(...given)
  if (twin) throw alreadyOurs(twin.name)
}

/** A scout stood there: ours is made, and the starter place it was is settled, in one step. Answers with it when this phone already sent it */
export async function provePlace(me: ScoutMe, input: PlaceInput & { id: string, starter?: string | null, provedAt?: string }): Promise<OurPlaceView> {
  const f = problemOf(input)
  const [rules, scouts] = await Promise.all([rulesNow(STARTER_RULES), rulesNow(SCOUT_RULES)])
  return await getAdminDB().transaction(async (tx) => {
    await lockPlaces(tx, me.orgId)
    const [sent] = await tx.select().from(ourPlace).where(eq(ourPlace.id, input.id)).limit(1)
    if (sent) {
      if (sent.organizationId !== me.orgId || sent.addedBy !== me.userId) throw scoutRefusal(409, 'That didn\'t save. Add it again.', { reason: 'id' })
      return ourView(sent)
    }
    const today = new Date(new Date().toISOString().slice(0, 10))
    if (await tx.$count(ourPlace, and(eq(ourPlace.addedBy, me.userId), gte(ourPlace.createdAt, today))) >= Number(rules.aDay)) throw scoutRefusal(429, `That's ${rules.aDay} places today, the most for one day. The rest are sent tomorrow.`, { reason: 'day' })
    const area = await scoutAreaOf(tx, me, scouts, f)
    if (input.starter) await notCopied(tx, input.starter, f)
    const settles = input.starter && await inReach(tx, input.starter, await areasOf(me, tx), Number(scouts.edgeMetres)) ? [input.starter] : []
    const twin = await twinOf(tx, me.orgId, input.id, f, Number(rules.sameMetres))
    if (twin && input.starter) {
      // Another scout proved it since this phone had signal: the starter place goes, and theirs stands
      if (await settleStarter(tx, settles, 'have_it')) await trace({ action: 'starter.gone', userId: me.userId, facts: { why: 'have_it', use: f.use } }, tx)
      return ourView(twin)
    }
    if (twin) throw alreadyOurs(twin.name)
    const [row] = await tx.insert(ourPlace).values({ id: input.id, organizationId: me.orgId, areaId: area.id, addedBy: me.userId, scoutId: me.userId, ...f, provedAt: phoneTime(input.provedAt) ?? new Date() }).returning()
    await settleStarter(tx, settles, 'place')
    await trace({ action: 'place.proved', subject: { type: 'our_place', id: input.id }, userId: me.userId, facts: { area: area.id, use: f.use, starter: settles.length > 0 } }, tx)
    return ourView(row!)
  })
}

/** Stood there again: what they saw now is what it is. One sent late never writes over a newer look, and what the office put right since the phone had it is never undone without being told */
export async function checkAgain(me: ScoutMe, id: string, input: PlaceInput & { provedAt?: string, was: { name: string, use: string } }): Promise<OurPlaceView> {
  const saw = problemOf(input)
  const [rules, scouts] = await Promise.all([rulesNow(STARTER_RULES), rulesNow(SCOUT_RULES)])
  return await getAdminDB().transaction(async (tx) => {
    await lockPlaces(tx, me.orgId)
    const areas = (await areasOf(me, tx)).map(a => a.id)
    const [now] = areas.length ? await tx.select().from(ourPlace).where(and(eq(ourPlace.id, id), eq(ourPlace.organizationId, me.orgId), inArray(ourPlace.areaId, areas), isNull(ourPlace.offAt))).for('update').limit(1) : []
    if (!now) throw scoutRefusal(404, 'This place isn\'t on our map any more.')
    const provedAt = phoneTime(input.provedAt) ?? new Date()
    if (provedAt <= now.provedAt) return ourView(now)
    // Left as the phone showed it: whatever it is by now stands
    const f = { ...saw, name: saw.name === input.was.name ? now.name : saw.name, use: saw.use === input.was.use ? now.use as PlaceUse : saw.use }
    if ((['name', 'use'] as const).some(k => now[k] !== input.was[k] && f[k] !== now[k])) throw scoutRefusal(409, `This changed since you opened it: it is ${now.name} now. Take this off and check it again.`, { reason: 'changed' })
    const area = await scoutAreaOf(tx, me, scouts, f)
    await refuseTwin(tx, me.orgId, id, f, Number(rules.sameMetres))
    const changed = (Object.keys(f) as Array<keyof typeof f>).filter(k => now[k] !== f[k])
    const [row] = await tx.update(ourPlace).set({ ...f, areaId: area.id, scoutId: me.userId, provedAt }).where(eq(ourPlace.id, id)).returning()
    await trace({ action: 'place.checked', subject: { type: 'our_place', id }, userId: me.userId, facts: { area: area.id, use: f.use }, change: changed.map(field => ({ field, before: '-', after: '-' })) }, tx)
    return ourView(row!)
  })
}

/** Nothing to keep there: it isn't, or we have it. Said twice, or of one settled meanwhile, it is as it was */
export async function starterGone(me: ScoutMe, id: string, why: GoneWhy): Promise<{ ok: true }> {
  const { edgeMetres } = await rulesNow(SCOUT_RULES)
  return await getAdminDB().transaction(async (tx) => {
    const [s] = await tx.select().from(starterPlace).where(and(eq(starterPlace.id, id), isNull(starterPlace.outcome))).for('update').limit(1)
    if (!s) return { ok: true }
    if (!await inReach(tx, id, await areasOf(me, tx), Number(edgeMetres))) throw scoutRefusal(404, 'That isn\'t in your areas.')
    await settleStarter(tx, [id], why)
    await trace({ action: 'starter.gone', userId: me.userId, facts: { why, use: s.use } }, tx)
    return { ok: true }
  })
}

/* ---- System → Starter places ---- */

/** No page read for this long: it stopped, and may be started again */
export const RUN_STALE_MS = 300_000
export async function lastRun() {
  const [r] = await getAdminDB().select({ id: starterRun.id, startedAt: starterRun.startedAt, beatAt: starterRun.beatAt, pages: starterRun.pages, added: starterRun.added, passed: starterRun.passed, endedAt: starterRun.endedAt, problem: starterRun.problem, by: user.name })
    .from(starterRun).leftJoin(user, eq(user.id, starterRun.startedBy)).orderBy(desc(starterRun.startedAt)).limit(1)
  return r ? { ...r, state: r.endedAt ? r.problem ? 'stopped' as const : 'done' as const : Date.now() - r.beatAt.getTime() > RUN_STALE_MS ? 'stopped' as const : 'running' as const } : null
}

export async function starterOffice() {
  const org = await platformOrg()
  const db = getAdminDB()
  const [run, uses, outcomes, regions, ours, [n]] = await Promise.all([
    lastRun(),
    db.select({ use: starterPlace.use, n: sql<number>`count(*)::int` }).from(starterPlace).where(isNull(starterPlace.outcome)).groupBy(starterPlace.use),
    db.select({ outcome: starterPlace.outcome, n: sql<number>`count(*)::int` }).from(starterPlace).where(isNotNull(starterPlace.outcome)).groupBy(starterPlace.outcome),
    db.select({ region: sql<string>`coalesce(${starterPlace.region}, '')`, n: sql<number>`count(*)::int` }).from(starterPlace).where(isNull(starterPlace.outcome)).groupBy(starterPlace.region).orderBy(asc(starterPlace.region)),
    db.select({ p: ourPlace, area: fieldArea.name, scout: user.name }).from(ourPlace).innerJoin(fieldArea, eq(fieldArea.id, ourPlace.areaId)).leftJoin(user, eq(user.id, ourPlace.scoutId)).where(eq(ourPlace.organizationId, org.id)).orderBy(desc(ourPlace.provedAt), desc(ourPlace.id)).limit(OURS_MOST),
    db.select({ ours: sql<number>`count(*) filter (where ${ourPlace.offAt} is null)::int` }).from(ourPlace).where(eq(ourPlace.organizationId, org.id))
  ])
  const waiting = Object.fromEntries(Object.keys(PLACE_USES).map(u => [u, uses.find(x => x.use === u)?.n ?? 0])) as Record<PlaceUse, number>
  return {
    run, waiting, waitingInAll: uses.reduce((a, x) => a + x.n, 0), regions,
    settled: Object.fromEntries(outcomes.map(o => [o.outcome!, o.n])) as Partial<Record<string, number>>,
    oursInAll: n?.ours ?? 0,
    ours: ours.map(({ p, area, scout }) => ({ ...ourView(p), area, scout, off: !!p.offAt }))
  }
}
export type StarterOffice = Awaited<ReturnType<typeof starterOffice>>

/** Lets go of what we won't check: one use, everywhere or in one region */
export async function dropStarter(by: string, use: PlaceUse, region: string | null) {
  return await getAdminDB().transaction(async (tx) => {
    const ids = (await tx.select({ id: starterPlace.id }).from(starterPlace).where(and(isNull(starterPlace.outcome), eq(starterPlace.use, use), region ? eq(starterPlace.region, region) : undefined))).map(r => r.id)
    const n = await settleStarter(tx, ids, 'dropped')
    await trace({ action: 'starter.dropped', level: 'platform', userId: by, facts: { use, dropped: n } }, tx)
    return { dropped: n }
  })
}

/** We are done with the open data: every row of it goes, settled ones too. Ours stay. Refused while it is being read */
export async function finishStarter(by: string, reason: string) {
  if ((await lastRun())?.state === 'running') throw createError({ statusCode: 409, statusMessage: 'Starter places are still coming in. Wait until that ends.' })
  return await getAdminDB().transaction(async (tx) => {
    // The runs first: a page still being written holds its run's row, so this waits for it, and none can follow
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('starter_run'))`)
    await tx.delete(starterRun)
    const left = await tx.$count(starterPlace, isNull(starterPlace.outcome))
    await tx.delete(starterPlace)
    await trace({ action: 'starter.finished', level: 'platform', userId: by, facts: { left }, words: { reason } }, tx)
    return { left }
  })
}

/** The office puts one of ours right, takes it off or puts it back. The pin is a scout's alone */
export async function changeOurs(by: string, id: string, given: { name?: string, use?: string, off?: boolean }) {
  const org = await platformOrg()
  const { sameMetres } = await rulesNow(STARTER_RULES)
  return await getAdminDB().transaction(async (tx) => {
    await lockPlaces(tx, org.id)
    const [now] = await tx.select().from(ourPlace).where(and(eq(ourPlace.id, id), eq(ourPlace.organizationId, org.id))).for('update').limit(1)
    if (!now) throw createError({ statusCode: 404, statusMessage: 'No such place' })
    const f = problemOf({ ...now, name: given.name ?? now.name, use: given.use ?? now.use })
    const off = given.off ?? !!now.offAt
    if (!off) await refuseTwin(tx, org.id, id, f, Number(sameMetres))
    await tx.update(ourPlace).set({ name: f.name, use: f.use, offAt: off ? now.offAt ?? new Date() : null }).where(eq(ourPlace.id, id))
    const say = (action: 'place.changed' | 'place.taken_off' | 'place.put_back', fields: string[] = []) => trace({ action, level: 'platform', userId: by, subject: { type: 'our_place', id }, change: fields.map(field => ({ field, before: '-', after: '-' })) }, tx)
    const changed = (['name', 'use'] as const).filter(k => now[k] !== f[k])
    if (changed.length) await say('place.changed', [...changed])
    if (off !== !!now.offAt) await say(off ? 'place.taken_off' : 'place.put_back')
    return { ok: true }
  })
}

/* ---- for guests ---- */

const PROVEN_MOST = 5000
/** Ours, for a guest typing where they start: a name, what it is and a pin, and nothing else (D483). Never a starter place, a prospect or an atlas entry */
export async function provenPlaces() {
  const rows = await getAdminDB().select({ name: ourPlace.name, use: ourPlace.use, lat: ourPlace.lat, lng: ourPlace.lng }).from(ourPlace).where(isNull(ourPlace.offAt)).orderBy(asc(ourPlace.name)).limit(PROVEN_MOST)
  return rows.map(r => ({ ...r, use: r.use as PlaceUse, region: nearestTown(r, 60)?.town.region ?? '' }))
}

/* ---- the import's own rows ---- */

/** A run begins, unless one is going */
export async function beginRun(by: string): Promise<string> {
  return await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('starter_run'))`)
    if ((await lastRun())?.state === 'running') throw createError({ statusCode: 409, statusMessage: 'They are coming in already.' })
    // One that stopped without a word: ended here, so its job, if it wakes, writes nothing
    await tx.update(starterRun).set({ endedAt: new Date(), problem: 'The server was restarted.' }).where(isNull(starterRun.endedAt))
    const [r] = await tx.insert(starterRun).values({ startedBy: by }).returning({ id: starterRun.id })
    await trace({ action: 'starter.import_started', level: 'platform', userId: by, subject: { type: 'starter_run', id: r!.id } }, tx)
    return r!.id
  })
}
export const oldRows = (since: Date) => and(isNull(starterPlace.outcome), lt(starterPlace.readAt, since))
