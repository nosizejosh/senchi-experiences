import { createHash } from 'node:crypto'
import { and, desc, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm'
import { basePlace, baseRead, baseSkip, baseTown, fieldProspect, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { ATLAS_RULES } from '../../shared/utils/atlasRules'
import { BASE_KINDS, baseKindsShown, DEGREE_METRES, samePlace, startersFor, type BaseGroup, type BaseReadFailure, type SameAs, type StarterPlace } from '../../shared/utils/basePlaces'
import { BASE_RULES } from '../../shared/utils/baseRules'
import type { ScoutArea } from '../../shared/utils/scouts'
import { BASE_READ_STALE_MS } from './baseRead'
import type { FieldTx, ScoutMe } from './prospects'

/**
 * What is read of the starter places (#1306, D482): a scout's list, and how
 * many there are for System → Scouts. Nothing else reads the tables
 * (tests/unit/field/base-places-apart.test.ts), so a row can't be sold, shown
 * to a guest, counted for R23 or used on a trip.
 */
export async function startersOf(me: ScoutMe, areas: ScoutArea[]): Promise<{ list: StarterPlace[], more: boolean }> {
  const open = areas.filter(a => a.open)
  const [rules, atlas] = await Promise.all([rulesNow(BASE_RULES), rulesNow(ATLAS_RULES)])
  const kinds = baseKindsShown(rules)
  if (!open.length || !kinds.length) return { list: [], more: false }
  // A box round each area first; the circle is worked out after
  const boxes = open.map((a) => {
    const [dLat, dLng] = [a.radiusMetres / DEGREE_METRES, a.radiusMetres / (DEGREE_METRES * Math.cos(a.lat * Math.PI / 180))]
    return and(gte(basePlace.lat, a.lat - dLat), lte(basePlace.lat, a.lat + dLat), gte(basePlace.lng, a.lng - dLng), lte(basePlace.lng, a.lng + dLng))
  })
  const db = getAdminDB()
  // Somebody's prospect says it is this one, or the business asked not to be found again. The table is named in full: Drizzle leaves it off a column it selects from one table
  const taken = sql<boolean>`(exists (select 1 from field_prospect p where p.base_place_id = base_place.id and p.organization_id = ${me.orgId}) or exists (select 1 from base_skip k where k.base_place_id = base_place.id))`
  const [rows, prospects] = await Promise.all([
    db.select({ id: basePlace.id, name: basePlace.name, kind: basePlace.kind, town: basePlace.town, lat: basePlace.lat, lng: basePlace.lng, taken }).from(basePlace)
      .where(and(inArray(basePlace.kind, kinds), or(...boxes), or(isNull(basePlace.goneAt), taken))),
    // Whoever found it. The scout isn't told there is one; it just isn't offered
    db.select({ name: fieldProspect.name, lat: fieldProspect.lat, lng: fieldProspect.lng }).from(fieldProspect).where(eq(fieldProspect.organizationId, me.orgId))
  ])
  // The one taken goes by its own name too: the scout typed the sign's, and theirs may have it twice
  const found = [...prospects, ...rows.filter(r => r.taken)]
  const free = rows.filter(r => !r.taken).map(({ taken: _t, ...r }): StarterPlace => r)
  return startersFor(free, open, found, { nearMetres: atlas.nearMetres, alikePercent: rules.alikePercent }, rules.mostOnPhone)
}

/** For the phone: the list it has already isn't sent again each minute (`x-starters`) */
export const startersTag = (s: { list: StarterPlace[], more: boolean }) => createHash('sha256').update(JSON.stringify(s)).digest('hex').slice(0, 16)

type Tx = Pick<FieldTx, 'select' | 'insert'>
/** The two numbers `skipBasePlaces()` goes by: read before its transaction */
export async function sameBasePlace() {
  const [rules, atlas] = await Promise.all([rulesNow(BASE_RULES), rulesNow(ATLAS_RULES)])
  return { nearMetres: atlas.nearMetres, alikePercent: rules.alikePercent }
}
/** A business asked to be deleted: the place it was started from, and any of theirs with its name and pin, is offered to no scout again (#1139, D482). Their ids alone are kept */
export async function skipBasePlaces(tx: Tx, p: { name: string, lat: number, lng: number, basePlaceId: string | null }, near: SameAs) {
  const reach = near.nearMetres / DEGREE_METRES
  const by = await tx.select({ id: basePlace.id, name: basePlace.name, lat: basePlace.lat, lng: basePlace.lng }).from(basePlace).where(and(gte(basePlace.lat, p.lat - reach), lte(basePlace.lat, p.lat + reach)))
  const ids = new Set([...(p.basePlaceId ? [p.basePlaceId] : []), ...by.filter(b => samePlace(b, p, near)).map(b => b.id)])
  if (ids.size) await tx.insert(baseSkip).values([...ids].map(basePlaceId => ({ basePlaceId }))).onConflictDoNothing()
}

export interface BaseOffice {
  reading: { startedAt: string, soFar: number } | null
  last: { status: 'done' | 'failed' | 'stopped' | 'removed', at: string, by: string | null, places: number, towns: number, added: number, changed: number, gone: number, /** Rows of theirs we couldn't read */ skipped: number, reason: BaseReadFailure | null } | null
  held: Record<BaseGroup, number> & { other: number, towns: number, all: number }
  /** Prospects started from one */
  started: number
}
export async function baseOffice(): Promise<BaseOffice> {
  const db = getAdminDB()
  const [reads, kinds, towns, all, started] = await Promise.all([
    db.select({ r: baseRead, by: user.name }).from(baseRead).leftJoin(user, eq(user.id, baseRead.startedBy)).orderBy(desc(baseRead.startedAt), desc(baseRead.id)).limit(2),
    db.select({ kind: basePlace.kind, n: sql<number>`count(*)::int` }).from(basePlace).where(isNull(basePlace.goneAt)).groupBy(basePlace.kind),
    db.$count(baseTown, isNull(baseTown.goneAt)),
    db.$count(basePlace),
    db.$count(fieldProspect, isNotNull(fieldProspect.basePlaceId))
  ])
  const going = reads.find(x => x.r.status === 'running' && x.r.startedAt.getTime() > Date.now() - BASE_READ_STALE_MS)
  const last = reads.find(x => x !== going)
  const held = { sights: 0, stays: 0, markets: 0, other: 0, towns, all: all + towns }
  for (const { kind, n } of kinds) held[BASE_KINDS[kind]?.group ?? 'other'] += n
  return {
    reading: going ? { startedAt: going.r.startedAt.toISOString(), soFar: going.r.places } : null,
    last: last ? {
      // One that broke off and nobody has started again since
      status: last.r.status === 'running' ? 'stopped' : last.r.status as 'done', at: (last.r.endedAt ?? last.r.startedAt).toISOString(), by: last.by,
      places: last.r.places, towns: last.r.towns, added: last.r.added, changed: last.r.changed, gone: last.r.gone, skipped: last.r.skipped, reason: last.r.reason as BaseReadFailure | null
    } : null,
    held, started
  }
}
