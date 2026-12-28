import { and, asc, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { product } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { ROAD_RULES } from '../../../catalogue/shared/utils/plannerRules'
import { onlyTown, onTheMap, townsOf, townWords } from '../../shared/utils/townsOf'

/**
 * Where a plan's stops are, in words, for its link (#1198). With none of
 * them on the map: the town their hosts' other listings are in, when that is
 * one town. Otherwise null, and the link says no place.
 */
export async function planTown(slugs: string[]): Promise<string | null> {
  if (!slugs.length) return null
  const db = getAdminDB()
  const [rows, rules] = await Promise.all([
    // An occasion's own stop may still be a draft (D41): it is on the plan, so its town may be said
    db.select({ slug: product.slug, kind: product.kind, lat: product.lat, lng: product.lng, host: product.organizationId }).from(product)
      .where(inArray(product.slug, slugs)).orderBy(sql`${product.status} = 'published' desc`, asc(product.createdAt)),
    rulesNow(ROAD_RULES)
  ])
  // Two businesses may use the same slug: the oldest published one, as the pages and the quote take
  const stops = slugs.flatMap(s => rows.find(r => r.slug === s) ?? [])
  // A stop far from any town has a place, just no name for it: never its host's town instead
  if (stops.some(onTheMap)) return townWords(townsOf(stops, rules))
  const hosts = [...new Set(stops.filter(s => s.kind !== 'transfer').map(s => s.host))]
  if (!hosts.length) return null
  return onlyTown(await db.select({ kind: product.kind, lat: product.lat, lng: product.lng }).from(product)
    .where(and(inArray(product.organizationId, hosts), eq(product.status, 'published'), isNotNull(product.lat))), rules)
}
