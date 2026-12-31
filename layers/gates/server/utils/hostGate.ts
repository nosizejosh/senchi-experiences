import { and, eq } from 'drizzle-orm'
import { gateAsk, organization, partnerProfile, product } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { readGuestPhoto } from '../../../files/server/utils/guestPhoto'
import { GATE_PHOTO_WIDTHS, type GatePoint } from '../../shared/utils/gate'
import { endChoices, roadEnds } from '../../shared/utils/roadEnds'
import { gateRow, isMeetKind, removeProductGate, saveGate, type GateInput } from './gates'
import { pinPage, type PinPage } from './pinPage'

/** A product's page in the back office: the gate guests are shown now, and what is needed to change it */
export interface HostGate {
  page: PinPage
  /** Guests are shown the partner's own gate: a save here makes one for this product alone */
  theirs: boolean
  /** It has a gate of its own, and the partner has one it could follow instead */
  canUseTheirs: boolean
  landmarkPin: GatePoint | null
  /** What a line of words says now, for a product with no gate yet */
  words: string | null
  pin: GatePoint | null
  ends: { from: string | null, to: string | null }
  towns: string[]
  checkedBy: string | null
  /** The host's own product: it pins the gate itself, on a phone */
  own: boolean
  canText: boolean
  asked: { at: string, until: string, used: boolean } | null
}
async function theirProduct(hostId: string, id: string) {
  const [p] = await getAdminDB().select({ id: product.id, kind: product.kind, lat: product.lat, lng: product.lng, words: product.meetingPoint, town: product.placeTown, supplierId: product.supplierOrganizationId, business: organization.name, phone: partnerProfile.whatsappContact })
    .from(product).innerJoin(organization, eq(organization.id, product.supplierOrganizationId)).leftJoin(partnerProfile, eq(partnerProfile.organizationId, organization.id)).where(and(eq(product.id, id), eq(product.organizationId, hostId))).limit(1)
  if (!p) throw createError({ statusCode: 404, statusMessage: 'Product not found' })
  return p
}

export async function hostGate(hostId: string, id: string, now = new Date()): Promise<HostGate> {
  const p = await theirProduct(hostId, id)
  const mine = { kind: 'product', organizationId: hostId, productId: id } as const
  const own = await gateRow(mine)
  const partners = p.supplierId === hostId ? null : await gateRow({ kind: 'business', organizationId: p.supplierId })
  const row = own ?? partners ?? (p.supplierId === hostId ? await gateRow({ kind: 'business', organizationId: hostId }) : null)
  const theirs = !own && !!row
  const place = p.lat != null && p.lng != null ? { lat: p.lat, lng: p.lng } : null
  const page = await pinPage(mine, { business: p.business, place, town: p.town })
  const shown = theirs ? (await pinPage({ kind: 'business', organizationId: p.supplierId }, { business: p.business, place, town: p.town })).gate : page.gate
  const [last] = (await getAdminDB().select().from(gateAsk).where(eq(gateAsk.productId, id)).orderBy(gateAsk.createdAt)).slice(-1)
  return {
    page: { ...page, gate: shown }, theirs, words: p.words, pin: place, own: p.supplierId === hostId, canText: !!p.phone, checkedBy: row?.checkedBy ?? null,
    canUseTheirs: !!own && !!partners,
    landmarkPin: row?.landmarkLat != null && row.landmarkLng != null ? { lat: row.landmarkLat, lng: row.landmarkLng } : null,
    ends: row?.fromTown ? { from: row.fromTown, to: row.toTown } : place ? roadEnds(place) : { from: null, to: null },
    towns: endChoices(row ?? place),
    asked: last && !last.stoppedAt && last.endsAt > now ? { at: last.createdAt.toISOString(), until: last.endsAt.toISOString(), used: !!last.usedAt } : null
  }
}

/** Refused before a photo is read: another host's product, or one guests don't go to */
export async function hostMeets(hostId: string, id: string) {
  const p = await theirProduct(hostId, id)
  if (!isMeetKind(p.kind)) throw createError({ statusCode: 409, statusMessage: 'Guests don\'t go to this one, so it has no gate.' })
  return p
}

export async function saveHostGate(hostId: string, id: string, input: GateInput, userId: string) {
  const p = await hostMeets(hostId, id)
  if (input.seen === undefined) throw createError({ statusCode: 400, statusMessage: 'Reload the page and try again.' })
  const mine = { kind: 'product', organizationId: hostId, productId: id } as const
  // Its first gate starts from the partner's, photo and all: a picture of its own, so each can be changed without the other
  const from = await gateRow(mine) ? null : await gateRow({ kind: 'business', organizationId: p.supplierId })
  if (from?.photoId && input.photo === undefined) {
    const bytes = await readGuestPhoto(from.photoId, GATE_PHOTO_WIDTHS[2])
    if (bytes) Object.assign(input, { photo: bytes, spot: from.spotX != null && from.spotY != null ? { x: from.spotX, y: from.spotY } : null })
  }
  return await saveGate(mine, { ...input, from }, { as: 'host', userId })
}

/** Takes a product's own gate off, so it follows its partner's again: only while there is one to follow */
export async function followPartner(hostId: string, id: string, seen: number, userId: string) {
  const p = await hostMeets(hostId, id)
  if (p.supplierId === hostId || !await gateRow({ kind: 'business', organizationId: p.supplierId })) throw createError({ statusCode: 409, statusMessage: 'The partner hasn\'t pinned a gate to follow.' })
  await removeProductGate(hostId, id, seen, userId)
}
