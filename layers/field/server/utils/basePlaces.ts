import { and, desc, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm'
import { basePlace, baseRead, baseTown, fieldProspect, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { ATLAS_RULES } from '../../shared/utils/atlasRules'
import { BASE_KINDS, baseKindsShown, DEGREE_METRES, startersFor, type BaseGroup, type BaseReadFailure, type StarterPlace } from '../../shared/utils/basePlaces'
import { BASE_RULES } from '../../shared/utils/baseRules'
import type { ScoutArea } from '../../shared/utils/scouts'
import { BASE_READ_STALE_MS } from './baseRead'
import type { ScoutMe } from './prospects'

/**
 * What is read of the starter places (#1306, D482): a scout's list, and how
 * many there are for System → Scouts. Nothing else reads the tables
 * (tests/unit/field/base-places-apart.test.ts), so a row can't be sold, shown
 * to a guest, counted for R23 or used on a trip.
 */
export async function startersOf(me: ScoutMe, areas: ScoutArea[]): Promise<{ list: StarterPlace[], more: boolean }> {
  const open = areas.filter(a => a.open)
  const [rules, near] = await Promise.all([rulesNow(BASE_RULES), rulesNow(ATLAS_RULES)])
  const kinds = baseKindsShown(rules)
  if (!open.length || !kinds.length) return { list: [], more: false }
  // A box round each area first; the circle is worked out after
  const boxes = open.map((a) => {
    const [dLat, dLng] = [a.radiusMetres / DEGREE_METRES, a.radiusMetres / (DEGREE_METRES * Math.cos(a.lat * Math.PI / 180))]
    return and(gte(basePlace.lat, a.lat - dLat), lte(basePlace.lat, a.lat + dLat), gte(basePlace.lng, a.lng - dLng), lte(basePlace.lng, a.lng + dLng))
  })
  const db = getAdminDB()
  const [rows, found] = await Promise.all([
    db.select({ id: basePlace.id, name: basePlace.name, kind: basePlace.kind, town: basePlace.town, lat: basePlace.lat, lng: basePlace.lng }).from(basePlace)
      .where(and(isNull(basePlace.goneAt), inArray(basePlace.kind, kinds), or(...boxes), sql`not exists (select 1 from field_prospect p where p.base_place_id = ${basePlace.id} and p.organization_id = ${me.orgId})`)),
    // Whoever found it. The scout isn't told there is one; it just isn't offered
    db.select({ name: fieldProspect.name, lat: fieldProspect.lat, lng: fieldProspect.lng }).from(fieldProspect).where(eq(fieldProspect.organizationId, me.orgId))
  ])
  return startersFor(rows, open, found, near, rules.mostOnPhone)
}

export interface BaseOffice {
  reading: { startedAt: string, soFar: number } | null
  last: { status: 'done' | 'failed' | 'stopped' | 'removed', at: string, by: string | null, places: number, towns: number, added: number, changed: number, gone: number, reason: BaseReadFailure | null } | null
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
      places: last.r.places, towns: last.r.towns, added: last.r.added, changed: last.r.changed, gone: last.r.gone, reason: last.r.reason as BaseReadFailure | null
    } : null,
    held, started
  }
}
