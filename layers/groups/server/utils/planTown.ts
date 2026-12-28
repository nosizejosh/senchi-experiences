import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import { product } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { ROAD_RULES } from '../../../catalogue/shared/utils/plannerRules'
import { townsOf, townWords } from '../../shared/utils/townsOf'

/**
 * Where a plan's stops are, in words, for its link (#1198). `outKm` in
 * System → Planner says how near a town a place counts as in it. With none of them on the map: the town
 * its hosts' other listings are in, when that is one town; otherwise null,
 * and the link says no place.
 */
export async function planTown(slugs: string[]): Promise<string | null> {
  if (!slugs.length) return null
  const db = getAdminDB()
  const [rows, { outKm }] = await Promise.all([
    db.select({ slug: product.slug, kind: product.kind, lat: product.lat, lng: product.lng, host: product.organizationId }).from(product).where(inArray(product.slug, slugs)),
    rulesNow(ROAD_RULES)
  ])
  const own = townsOf(slugs.flatMap(s => rows.filter(r => r.slug === s)), outKm)
  if (own.length) return townWords(own)
  const hosts = [...new Set(rows.filter(r => r.kind !== 'transfer').map(r => r.host))]
  if (!hosts.length) return null
  const theirs = townsOf(await db.select({ kind: product.kind, lat: product.lat, lng: product.lng }).from(product)
    .where(and(inArray(product.organizationId, hosts), eq(product.status, 'published'), isNotNull(product.lat))), outKm)
  return theirs.length === 1 ? theirs[0]! : null
}
