import { and, eq, inArray, ne, sql } from 'drizzle-orm'
import { organization, product } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { nearestTown } from '../../../catalogue/app/lib/ghanaTowns'
import type { GatePoint, GateView } from '../../shared/utils/gate'
import { GATE_RULES } from '../../shared/utils/gateRules'
import { gatePath, gateRow, gateView, MEET_KINDS, saveGate, gateWordsOf, type GateBy, type GateOf } from './gates'

/** Everything the page to pin a gate shows, the same for a partner signed in, for whoever was sent a link, and after a save */
export interface PinPage {
  business: string
  /** The gate it has now, and its number for a later save; null before the first */
  gate: GateView | null
  version: number | null
  /** The landmark has a pin of its own */
  landmarkPinned: boolean
  /** The town guests are told, to ask again when the pin is far from it */
  town: { name: string } & GatePoint | null
  sureMetres: number
  farKm: number
  /** Its public link, and whether it opens yet: only while something there is on sale */
  link: string
  open: boolean
  /** What guests see it on */
  shows: Array<{ name: string, status: string }>
}

export async function pinPage(of: Exclude<GateOf, { kind: 'guest' }>, at: { business: string, place: GatePoint | null, town: string | null }): Promise<PinPage> {
  const db = getAdminDB()
  const rules = await rulesNow(GATE_RULES)
  const row = await gateRow(of)
  const supplied = of.kind === 'business' ? eq(product.supplierOrganizationId, of.organizationId) : eq(product.id, of.productId)
  const theirs = await db.select({ id: product.id, name: product.name, slug: product.slug, status: product.status, lat: product.lat, lng: product.lng, business: organization.slug, orgLat: organization.placeLat, orgLng: organization.placeLng, orgTown: organization.placeTown, own: sql<boolean>`exists (select 1 from gate g where g.product_id = ${product.id})` })
    .from(product).innerJoin(organization, eq(organization.id, product.supplierOrganizationId)).where(and(supplied, inArray(product.kind, [...MEET_KINDS]), ne(product.inStay, 'only'))).orderBy(product.name)
  const first = theirs[0]
  // Where guests are told it is: said by the caller, else the first thing they do there, else the business's own place
  const place = at.place ?? (first?.lat != null && first.lng != null ? { lat: first.lat, lng: first.lng } : first?.orgLat != null && first.orgLng != null ? { lat: first.orgLat, lng: first.orgLng } : null)
  const town = place && nearestTown(place, 15)?.town
  const [org] = first ? [{ slug: first.business }] : await db.select({ slug: organization.slug }).from(organization).where(eq(organization.id, of.organizationId)).limit(1)
  const open = theirs.some(p => p.status === 'published')
  return {
    business: at.business,
    gate: row && gateView(row, { name: at.business, open: false, rules }),
    version: row?.version ?? null,
    landmarkPinned: row?.landmarkLat != null,
    town: place && town ? { name: at.town ?? town.name, ...place } : null,
    sureMetres: rules.sureMetres,
    farKm: rules.farKm,
    link: gatePath(org!.slug!, of.kind === 'product' ? first?.slug : null),
    open,
    // What follows this gate: a product with one of its own doesn't; a draft shows nothing once others are on sale
    shows: theirs.filter(p => (of.kind === 'product' || !p.own) && (!open || p.status === 'published')).map(p => ({ name: p.name, status: p.status }))
  }
}

/** The landmark's own pin, added later: everything else stays as it was said */
export async function pinLandmark(of: GateOf, pin: GatePoint & { within: number | null }, by: { as: GateBy, userId: string | null, ask?: string }) {
  const row = await gateRow(of)
  if (!row?.landmark) throw createError({ statusCode: 409, statusMessage: 'Pin your gate first, and name the place near it.' })
  const { sureMetres } = await rulesNow(GATE_RULES)
  if (pin.within != null && pin.within > sureMetres) throw createError({ statusCode: 422, statusMessage: `Your phone is only sure to within ${Math.round(pin.within)} m. Step into the open and try again.` })
  await saveGate(of, { words: gateWordsOf(row), pin: null, there: false, landmarkPin: pin, seen: row.version }, by)
}
