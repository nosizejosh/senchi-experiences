import { and, eq, inArray, ne, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { v4 as uuidv4 } from 'uuid'
import { gate, organization, product } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { clearPublicCaches } from '../../../catalogue/server/utils/publicCache'
import { straightKm } from '../../../catalogue/shared/utils/nearYou'
import { inGhana } from '../../../field/shared/utils/starter'
import { checkGateWords, GATE_PHOTO_WIDTHS, gateMeetingPoint, gateMetres, isGatePoint, type GatePoint, type GateView, type GateWords } from '../../shared/utils/gate'
import { GATE_RULES, type GateRules } from '../../shared/utils/gateRules'
import { endPoints, isRoadEnd, isTownPoint } from '../../shared/utils/roadEnds'
import { dropGatePhotos, gatePhotoAddress, keepGatePhoto } from './gatePhoto'

/**
 * Gates (#1307, D484): one a business, one a product that meets somewhere
 * else, one a guest's pick-up. A product's own wins over its business's, and
 * a link names the product or the business, never a gate, so whatever is
 * pinned later is what every link already sent shows. docs/code/85-gates.md
 */
export type GateRow = typeof gate.$inferSelect
type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]
type Db = ReturnType<typeof getAdminDB> | Tx

export type GateOf =
  | { kind: 'business', organizationId: string }
  | { kind: 'product', organizationId: string, productId: string }
  | { kind: 'guest', organizationId: string, bookingLineId: string }
export type GateBy = 'partner' | 'scout' | 'host' | 'guest'

/** What guests go to. A ride comes to them, and an extra comes with something else */
export const MEET_KINDS = ['experience', 'meal', 'day_pass', 'stay_night'] as const
/** Kinds guests go to, and not served in a flat they are staying in already */
const HERE = and(inArray(product.kind, [...MEET_KINDS]), ne(product.inStay, 'only'))!
export const isMeetKind = (kind: string | null | undefined) => (MEET_KINDS as readonly string[]).includes(kind ?? '')

export const ghanaDay = (now = new Date()) => now.toISOString().slice(0, 10)
const refuse = (statusCode: number, statusMessage: string, data?: Record<string, unknown>) => createError({ statusCode, statusMessage, data })

const isOf = (of: GateOf): SQL => of.kind === 'business'
  ? and(eq(gate.kind, 'business'), eq(gate.organizationId, of.organizationId))!
  : of.kind === 'product' ? eq(gate.productId, of.productId) : eq(gate.bookingLineId, of.bookingLineId)
export const gateRow = async (of: GateOf, db: Db = getAdminDB()): Promise<GateRow | null> => (await db.select().from(gate).where(isOf(of)).limit(1))[0] ?? null

/* ---------- reading ---------- */

const landmarkPin = (r: GateRow): GatePoint | null => r.landmarkLat != null && r.landmarkLng != null ? { lat: r.landmarkLat, lng: r.landmarkLng } : null
export const gateWordsOf = (r: GateRow): GateWords => ({ landmark: r.landmark, place: r.place as GateWords['place'], side: r.side as GateWords['side'], from: r.fromTown, to: r.toTown, look: r.look })
export const metresOf = (r: GateRow) => gateMetres(r, landmarkPin(r), (r.withinMetres ?? 0) + (r.landmarkWithin ?? 0))

/** A gate as pages draw it. `open`: anybody may see its photo now; otherwise its address is sealed for whoever this answer goes to */
export function gateView(r: GateRow, o: { name: string | null, open: boolean, rules: GateRules }, now = new Date()): GateView {
  const day = ghanaDay(new Date(now.getTime() - o.rules.movedDays * 86_400_000))
  const at = (w: number) => gatePhotoAddress(r.photoId!, w, o.open, now.getTime())
  return {
    ...gateWordsOf(r),
    name: o.name,
    pin: { lat: r.lat, lng: r.lng },
    metres: metresOf(r),
    ends: endPoints([r.fromTown, r.toTown]),
    photo: r.photoId ? { small: at(GATE_PHOTO_WIDTHS[1]), large: at(GATE_PHOTO_WIDTHS[2]), spot: r.spotX != null && r.spotY != null ? { x: r.spotX, y: r.spotY } : null } : null,
    checkedOn: r.checkedOn,
    movedOn: r.movedOn && r.movedOn > day ? r.movedOn : null
  }
}

export const gatePath = (business: string, productSlug?: string | null) => `/at/${business}${productSlug ? `/${productSlug}` : ''}`

export interface ProductGate { row: GateRow, own: boolean, view: GateView, /** Its link, which opens for anybody while `open` */ path: string, open: boolean }
/** The gate of each product that has one, its own or its business's: for its page, a booking and a message. On sale or not: the caller says who may see it */
export async function productGates(productIds: string[], db: Db = getAdminDB()): Promise<Map<string, ProductGate>> {
  const out = new Map<string, ProductGate>()
  const ids = [...new Set(productIds)]
  if (!ids.length) return out
  const [own, theirs] = [alias(gate, 'own'), alias(gate, 'theirs')]
  const rows = await db.select({ id: product.id, slug: product.slug, status: product.status, business: organization.slug, name: organization.name, own, theirs })
    .from(product).innerJoin(organization, eq(organization.id, product.supplierOrganizationId))
    .leftJoin(own, eq(own.productId, product.id))
    .leftJoin(theirs, and(eq(theirs.kind, 'business'), eq(theirs.organizationId, product.supplierOrganizationId)))
    .where(and(inArray(product.id, ids), HERE))
  if (!rows.some(r => r.own || r.theirs)) return out
  const rules = await rulesNow(GATE_RULES)
  for (const r of rows) {
    const row = r.own ?? r.theirs
    if (!row) continue
    const open = r.status === 'published'
    out.set(r.id, { row, own: !!r.own, open, path: gatePath(r.business!, r.slug), view: gateView(row, { name: r.name, open, rules }) })
  }
  return out
}

export type PublicGate =
  | { state: 'on', gate: GateView, /** Counts up with each change: the preview's address has it, so a chat app that kept the old picture asks for the new */ version: number, business: string, /** Where to book what is on sale there */ book: { label: string, path: string } }
  | { state: 'off', business: string }
/**
 * What a public link opens (D484): the gate while something of theirs is on
 * sale, word that they take no guests now once it was, and null, the same as
 * for no such business, for anything never sold. So a business we only know of
 * from the atlas (D455) or are still setting up is never named here.
 */
export async function publicGate(business: string, productSlug: string | null): Promise<PublicGate | null> {
  const db = getAdminDB()
  const [org] = await db.select({ id: organization.id, name: organization.name, slug: organization.slug, isPartner: organization.isPartner }).from(organization).where(eq(organization.slug, business)).limit(1)
  if (!org) return null
  const theirs = await db.select({ id: product.id, slug: product.slug, name: product.name, kind: product.kind, status: product.status, host: product.organizationId, own: sql<boolean>`exists (select 1 from gate g where g.product_id = ${product.id})` }).from(product)
    .where(and(eq(product.supplierOrganizationId, org.id), HERE, ...(productSlug ? [eq(product.slug, productSlug)] : []))).orderBy(product.createdAt)
  const onSale = theirs.filter(p => p.status === 'published')
  if (!onSale.length) return theirs.some(p => p.status === 'unpublished') && (await anyGate(org.id, theirs.map(p => p.id), !productSlug)) ? { state: 'off', business: org.name } : null
  const rules = await rulesNow(GATE_RULES)
  const row = productSlug ? (await productGates([onSale[0]!.id])).get(onSale[0]!.id)?.row ?? null : await gateRow({ kind: 'business', organizationId: org.id })
  if (!row) return null
  const one = onSale.length === 1 || productSlug ? onSale[0]! : null
  const path = one ? `/${one.kind === 'stay_night' ? 'stays' : 'experiences'}/${one.slug}` : org.isPartner ? `/partners/${org.slug}` : '/'
  return { state: 'on', business: org.name, version: row.version, gate: gateView(row, { name: org.name, open: true, rules }), book: { label: one ? `See ${one.name}` : 'See what they do', path } }
}
const anyGate = async (orgId: string, productIds: string[], business: boolean) => (await getAdminDB().select({ id: gate.id }).from(gate)
  .where(sql`(${gate.kind} = 'business' and ${gate.organizationId} = ${orgId}::uuid) or ${business || !productIds.length ? sql`false` : inArray(gate.productId, productIds)}`).limit(1)).length > 0

/** Anybody may see this photo now: a public link shows it */
export async function gatePhotoOpen(photoId: string): Promise<boolean> {
  const rows = (await getAdminDB().execute(sql`
    select 1 from gate g join product p on p.status = 'published' and p.in_stay <> 'only' and p.kind in (${sql.join(MEET_KINDS.map(k => sql`${k}`), sql`, `)})
      and (p.id = g.product_id or (g.kind = 'business' and p.supplier_organization_id = g.organization_id))
    where g.photo_id = ${photoId}::uuid limit 1`)).rows
  return rows.length > 0
}

/* ---------- pinning ---------- */

export interface GateInput {
  words: { [K in keyof GateWords]?: unknown }
  /** Null: the pin it has */
  pin: (GatePoint & { within: number | null }) | null
  /** Whoever pins it stands there: the pin is their phone's, not one typed or pasted */
  there: boolean
  /** The day they stood there, when it is only told now: a scout's */
  on?: string
  /** Left out: as it is; null: taken off */
  landmarkPin?: (GatePoint & { within: number | null }) | null
  /** Left out: as it is; null: taken off */
  photo?: Uint8Array | null
  spot?: { x: number, y: number } | null
  /** The version the page showed: another save since is refused, never undone. Left out by somebody standing there */
  seen?: number | null
  /** The first gate of a product that used its partner's: what isn't said stays as theirs says it */
  from?: GateRow | null
}

/** Pins a gate, or changes it, and puts the words and the pin of everything that meets there in step */
export async function saveGate(of: GateOf, input: GateInput, by: { as: GateBy, userId: string | null, ask?: string }): Promise<GateRow> {
  const checked = checkGateWords(input.words, { road: by.as === 'partner' || by.as === 'scout' })
  if ('problem' in checked) throw refuse(422, checked.problem, { field: checked.field })
  const { words } = checked
  if (!isRoadEnd(words.from) || !isRoadEnd(words.to)) throw refuse(422, 'Choose both towns from the list.', { field: 'from' })
  for (const p of [input.pin, input.landmarkPin]) {
    if (p && !isGatePoint(p)) throw refuse(422, 'That pin can\'t be read. Try again.', { field: 'pin' })
    if (p && !inGhana(p)) throw refuse(422, 'That pin isn\'t in Ghana. Pin it again at the gate.', { field: 'pin' })
  }
  const rules = await rulesNow(GATE_RULES)
  const photoId = input.photo ? uuidv4() : null
  if (photoId) await keepGatePhoto(photoId, input.photo!)
  const row = await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`gate:${of.kind}:${of.kind === 'business' ? of.organizationId : of.kind === 'product' ? of.productId : of.bookingLineId}`}))`)
    const was = await gateRow(of, tx)
    if (input.seen !== undefined && (was?.version ?? null) !== input.seen) throw refuse(409, 'The gate changed since you opened it. Reload the page, then make your change again.')
    const base = was ?? input.from ?? null
    const pin = input.pin ?? (base && { lat: base.lat, lng: base.lng, within: base.withinMetres })
    if (!pin) throw refuse(422, 'Pin the gate first.', { field: 'pin' })
    const same = !!base && base.lat === pin.lat && base.lng === pin.lng
    const stood = !!input.pin && input.there
    const sure = stood && pin.within != null && pin.within <= rules.sureMetres
    const today = ghanaDay()
    // A product's first own gate moves its guests from the partner's too
    const moved = !!base && straightKm(base, pin) * 1000 >= rules.movedMetres
    // Another landmark's pin is not this one's
    const mark = input.landmarkPin !== undefined ? input.landmarkPin : base?.landmark === words.landmark && landmarkPin(base!) ? { ...landmarkPin(base!)!, within: base!.landmarkWithin } : null
    const keepsPhoto = input.photo === undefined ? was?.photoId ?? null : photoId
    const spot = !keepsPhoto ? null : input.spot !== undefined ? input.spot : keepsPhoto === was?.photoId && was?.spotX != null ? { x: was.spotX, y: was.spotY! } : null
    const next = {
      lat: pin.lat, lng: pin.lng, withinMetres: same && !stood ? base!.withinMetres : pin.within == null ? null : Math.round(pin.within),
      landmark: words.landmark, landmarkLat: words.landmark && mark ? mark.lat : null, landmarkLng: words.landmark && mark ? mark.lng : null, landmarkWithin: words.landmark && mark?.within != null ? Math.round(mark.within) : null,
      place: words.place, side: words.side, fromTown: words.from, toTown: words.to, look: words.look,
      photoId: keepsPhoto, spotX: spot ? Math.round(spot.x) : null, spotY: spot ? Math.round(spot.y) : null,
      checkedOn: sure ? input.on ?? today : same && !stood ? base!.checkedOn : null, checkedBy: sure ? by.as : same && !stood ? base!.checkedBy : null,
      movedOn: moved ? today : base?.movedOn ?? null
    }
    const [saved] = was
      ? await tx.update(gate).set({ ...next, version: was.version + 1 }).where(eq(gate.id, was.id)).returning()
      : await tx.insert(gate).values({ ...next, kind: of.kind, organizationId: of.organizationId, productId: of.kind === 'product' ? of.productId : null, bookingLineId: of.kind === 'guest' ? of.bookingLineId : null }).returning()
    if (was?.photoId && was.photoId !== keepsPhoto) await dropGatePhotos([was.photoId], tx)
    await inStep(tx, of, saved!)
    // Never the pin, nor what they typed
    await trace({
      action: was ? 'gate.changed' : 'gate.pinned', userId: by.userId,
      subject: of.kind === 'business' ? { type: 'organization', id: of.organizationId } : of.kind === 'product' ? { type: 'product', id: of.productId } : { type: 'booking_line', id: of.bookingLineId },
      facts: { gate: saved!.id, of: of.kind, by: by.as, there: stood, sure, moved, photo: !!keepsPhoto, ...(by.ask ? { ask: by.ask } : {}) }
    }, tx)
    return saved!
  })
  if (of.kind !== 'guest') await clearPublicCaches()
  return row
}

/** Everything that meets at this gate says so in its line of words, and is where its pin is (D484): lists, searches, forecasts and travel times read those */
async function inStep(tx: Tx, of: GateOf, r: GateRow) {
  if (of.kind === 'guest') return
  const whose = of.kind === 'product' ? eq(product.id, of.productId) : and(eq(product.supplierOrganizationId, of.organizationId), sql`not exists (select 1 from gate g where g.product_id = ${product.id})`)!
  const [org] = of.kind === 'business'
    ? await tx.select({ name: organization.name }).from(organization).where(eq(organization.id, of.organizationId)).limit(1)
    : await tx.select({ name: organization.name }).from(product).innerJoin(organization, eq(organization.id, product.supplierOrganizationId)).where(eq(product.id, of.productId)).limit(1)
  await tx.update(product).set({ meetingPoint: gateMeetingPoint({ ...gateWordsOf(r), metres: metresOf(r), name: org!.name }), lat: r.lat, lng: r.lng }).where(and(whose, HERE))
}
/** A product's own gate, taken off by its host: the partner's stands again. The pin and the words follow */
export async function removeProductGate(hostId: string, productId: string, seen: number, userId: string) {
  await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`gate:product:${productId}`}))`)
    const was = await gateRow({ kind: 'product', organizationId: hostId, productId }, tx)
    if (!was || was.version !== seen) throw refuse(409, 'The gate changed since you opened it. Reload the page, then make your change again.')
    await tx.delete(gate).where(and(eq(gate.id, was.id), eq(gate.kind, 'product')))
    if (was.photoId) await dropGatePhotos([was.photoId], tx)
    await meetAtTheirGate(tx, productId)
    await trace({ action: 'gate.own_off', userId, subject: { type: 'product', id: productId }, facts: { gate: was.id } }, tx)
  })
  await clearPublicCaches()
}
/** A product just made, or whose words just changed: its business's gate says where, once there is one */
export async function meetAtTheirGate(tx: Tx, productId: string) {
  const [p] = await tx.select({ supplier: product.supplierOrganizationId, own: sql<boolean>`exists (select 1 from gate g where g.product_id = ${product.id})`, host: product.organizationId }).from(product).where(eq(product.id, productId)).limit(1)
  const of: GateOf | null = p ? p.own ? { kind: 'product', organizationId: p.host, productId } : { kind: 'business', organizationId: p.supplier } : null
  const row = of && await gateRow(of, tx)
  if (row) await inStep(tx, of, row)
}

/* ---------- where a stop is ---------- */

/** A gate at a stop on a trip: drawn there, and its link while that opens for anybody */
export interface StopGate { view: GateView, path: string | null }
export interface StopPlace { place: string | null, /** Where Directions goes; null when all we have is a town's own point, which the words beat */ at: GatePoint | null, gate: StopGate | null }
type Placed = { id: string, meetingPoint: string | null, lat: number | null, lng: number | null }
export const pinOf = (p: { lat?: number | null, lng?: number | null }): GatePoint | null => p.lat != null && p.lng != null && !isTownPoint({ lat: p.lat, lng: p.lng }) ? { lat: p.lat, lng: p.lng } : null
/** Each product's meeting place as it is now, for the days of a booking already made: on sale or not (D484) */
export async function stopPlaces(products: Placed[]): Promise<Map<string, StopPlace>> {
  const gates = await productGates(products.map(p => p.id))
  return new Map(products.map((p) => {
    const g = gates.get(p.id)
    return [p.id, { place: p.meetingPoint, at: g ? g.view.pin : pinOf(p), gate: g ? { view: g.view, path: g.open ? g.path : null } : null }]
  }))
}
