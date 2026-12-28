import { and, asc, count, eq, lt, sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { member, partnerListing, product, productPhoto } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { onTheTeam } from '~~/server/utils/teamGate'
import { destroyGuestPhoto, drawGuestPhoto, storeGuestPhoto } from '../../../files/server/utils/guestPhoto'
import { LISTING_PHOTO_LEAST_WIDTH, LISTING_PHOTO_WORDS, LISTING_UPLOADS_MAX } from '../../shared/utils/listingPhoto'
import { OWN_PHOTO_WIDTHS, ownPhotoAddress, ownPhotoId, type ProductPhoto } from '../../shared/utils/photos'

/**
 * Photos partners upload for their listings (#744, D324). An uploaded photo
 * never changes once it is kept: another picture is another photo with
 * another address, so what the host accepted is what guests see.
 */
type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]
const fail = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })

/** Draws it, keeps it and records it against the listing; it is on the listing once the partner saves */
export async function addListingPhoto(l: { id: string, organizationId: string, partnerOrganizationId: string }, bytes: Uint8Array, userId: string): Promise<{ src: string }> {
  const db = getAdminDB()
  const [held] = await db.select({ n: count() }).from(productPhoto).where(eq(productPhoto.listingId, l.id))
  if ((held?.n ?? 0) >= LISTING_UPLOADS_MAX) throw fail(409, LISTING_PHOTO_WORDS.many)
  const drawn = await drawGuestPhoto(bytes, OWN_PHOTO_WIDTHS, LISTING_PHOTO_LEAST_WIDTH, LISTING_PHOTO_WORDS)
  const id = uuidv7()
  await storeGuestPhoto(id, drawn)
  try {
    await db.insert(productPhoto).values({ id, organizationId: l.organizationId, partnerOrganizationId: l.partnerOrganizationId, listingId: l.id, uploadedBy: userId })
  }
  catch (e) {
    await destroyGuestPhoto(id, OWN_PHOTO_WIDTHS).catch(() => {})
    throw e
  }
  await logAuditEvent({ userId, category: 'catalogue', action: 'listing.photo_added', targetType: 'partner_listing', targetId: l.id, status: 'success', details: JSON.stringify({ photo: id }) })
  return { src: ownPhotoAddress(id) }
}

/**
 * The photos a partner may save on a listing: ones it uploaded for this
 * listing, and, on a change, ones the product or the change already had
 * (their credit kept). Any other address is refused, another partner's photo
 * and a pasted link alike: a link's picture could be swapped after the host
 * accepted it. The uploads are locked until the save is done, so the nightly
 * job can't destroy one in between.
 */
export async function allowedPhotos(tx: Tx, listingId: string, sent: { src: string, alt: string }[], had: ProductPhoto[]): Promise<ProductPhoto[]> {
  const mine = new Set((await tx.select({ id: productPhoto.id }).from(productPhoto).where(eq(productPhoto.listingId, listingId)).orderBy(asc(productPhoto.id)).for('share')).map(p => ownPhotoAddress(p.id)))
  const known = new Map(had.map(p => [p.src, p]))
  if (new Set(sent.map(p => p.src)).size !== sent.length) throw fail(400, 'The same photo is there twice')
  return sent.map(({ src, alt }) => {
    if (!mine.has(src) && !known.has(src)) throw fail(400, 'One of the photos isn\'t yours to use here. Take it off and upload it again.')
    const credit = known.get(src)?.credit
    return credit ? { src, alt, credit } : { src, alt }
  })
}

/**
 * Who may see an uploaded photo: everyone while a product on sale shows it;
 * otherwise only the partner's members, the host's once the listing was sent
 * or its product has it, and sys-admins. Null for anyone else, as for no such
 * photo, so an address says nothing.
 */
export async function photoAudience(id: string, viewer: () => Promise<{ id: string, role?: string | null } | null>): Promise<'public' | 'private' | null> {
  const db = getAdminDB()
  const [row] = await db.select({ partner: productPhoto.partnerOrganizationId, host: productPhoto.organizationId, sent: partnerListing.status, status: product.status, photos: product.photos })
    .from(productPhoto).leftJoin(partnerListing, eq(partnerListing.id, productPhoto.listingId)).leftJoin(product, eq(product.id, partnerListing.productId))
    .where(eq(productPhoto.id, id)).limit(1)
  if (!row) return null
  const onProduct = !!row.photos?.some(p => ownPhotoId(p.src) === id)
  if (onProduct && row.status === 'published') return 'public'
  const user = await viewer()
  if (!user) return null
  if (isSystemAdmin(user.role)) return 'private'
  const orgs = (await db.select({ id: member.organizationId }).from(member).where(and(eq(member.userId, user.id), onTheTeam))).map(m => m.id)
  if (row.partner && orgs.includes(row.partner)) return 'private'
  return orgs.includes(row.host) && (onProduct || (!!row.sent && row.sent !== 'draft')) ? 'private' : null
}

/**
 * Nothing names it: no product shows it, and no listing the partner can still
 * open holds it (once one is accepted, the product's own list counts)
 */
const has = sql`jsonb_build_array(jsonb_build_object('src', ${ownPhotoAddress('{id}').split('{id}')[0]!} || ${productPhoto.id}::text || ${ownPhotoAddress('{id}').split('{id}')[1]!}))`
const unused = sql`not exists (select 1 from ${product} where ${product.photos} @> ${has})
  and not exists (select 1 from ${partnerListing} where ${partnerListing.status} <> 'accepted' and (${partnerListing.details}->'photos' @> ${has} or ${partnerListing.base}->'photos' @> ${has}))`

export const PHOTO_SWEEP_QUEUE = 'catalogue.photo-sweep'
/** An upload not saved yet is left alone this long */
const SWEEP_AFTER = sql`interval '1 day'`

/**
 * Destroys photos nothing names any more (taken off, never saved, declined
 * and deleted), a day after they were uploaded: the stored copies, then the
 * record. One the store refuses keeps its record and is tried the next night.
 */
export async function sweepListingPhotos() {
  const db = getAdminDB()
  const old = await db.select({ id: productPhoto.id }).from(productPhoto).where(and(lt(productPhoto.createdAt, sql`now() - ${SWEEP_AFTER}`), unused)).orderBy(asc(productPhoto.id))
  const out = { destroyed: 0, failed: 0 }
  for (const { id } of old) {
    try {
      out.destroyed += await db.transaction(async (tx) => {
        // Locked first, then looked at again: a save that took it meanwhile is seen (allowedPhotos)
        const [row] = await tx.select({ id: productPhoto.id }).from(productPhoto).where(eq(productPhoto.id, id)).for('update').limit(1)
        if (!row) return 0
        const [spare] = await tx.select({ id: productPhoto.id }).from(productPhoto).where(and(eq(productPhoto.id, id), unused)).limit(1)
        if (!spare) return 0
        await destroyGuestPhoto(id, OWN_PHOTO_WIDTHS)
        await tx.delete(productPhoto).where(eq(productPhoto.id, id))
        return 1
      })
    }
    catch (e) {
      out.failed++
      console.warn(`[photos] ${id} not destroyed: ${String((e as Error)?.message ?? e).slice(0, 120)}`)
    }
  }
  return out
}
