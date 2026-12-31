import { and, asc, eq, gte, isNull, ne, sql } from 'drizzle-orm'
import { contentItem, organization, product } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { readGuestPhoto } from '../../../files/server/utils/guestPhoto'
import { OWN_PHOTO_WIDTHS, ownPhotoId } from '../../../catalogue/shared/utils/photos'

/**
 * New partners and what their launch kit can be made of (#1101, D513): what
 * they have on sale, and the photos they uploaded for it (D324). A photo by
 * link can't be one: we don't hold its file, so we couldn't put in its name
 * that AI made it.
 */
const onSale = and(eq(product.status, 'published'), ne(product.inStay, 'only'))
const COLUMNS = { partnerId: organization.id, partner: organization.name, partnerSlug: organization.slug, since: organization.partnerSince, productId: product.id, slug: product.slug, kind: product.kind, name: product.name, description: product.description, included: product.included, photos: product.photos }
const own = (photos: { src: string, alt: string }[] | null) => (photos ?? []).flatMap(p => { const id = ownPhotoId(p.src); return id ? [{ id, src: p.src, alt: p.alt }] : [] })

/** Partners who joined in the last days, have something on sale, and have no kit */
export async function partnersWithoutKit(days: number) {
  const rows = await getAdminDB().select(COLUMNS).from(organization).innerJoin(product, eq(product.supplierOrganizationId, organization.id))
    .leftJoin(contentItem, and(eq(contentItem.partnerOrganizationId, organization.id), ne(contentItem.status, 'off')))
    .where(and(eq(organization.isPartner, true), gte(organization.partnerSince, sql`now() - make_interval(days => ${days})`), onSale, isNull(contentItem.id))).orderBy(sql`${organization.partnerSince} desc`, asc(organization.name), asc(product.name)).limit(300)
  const out = new Map<string, { id: string, name: string, since: string, products: Array<{ id: string, name: string, photos: ReturnType<typeof own> }> }>()
  for (const r of rows) {
    const p = out.get(r.partnerId) ?? { id: r.partnerId, name: r.partner, since: r.since!.toISOString(), products: [] }
    p.products.push({ id: r.productId, name: r.name, photos: own(r.photos) })
    out.set(r.partnerId, p)
  }
  return [...out.values()]
}

/** A kit's partner, product and picture as they stand now, or why it can't be made or used */
export async function kitNow(o: { partnerId: string, productId: string, photoId: string }) {
  const [row] = await getAdminDB().select(COLUMNS).from(product).innerJoin(organization, eq(organization.id, product.supplierOrganizationId))
    .where(and(eq(product.id, o.productId), eq(organization.id, o.partnerId), eq(organization.isPartner, true), onSale)).limit(1)
  if (!row?.partnerSlug) return { why: 'What the kit is about isn\'t on sale any more.' }
  const photo = own(row.photos).find(p => p.id === o.photoId)
  if (!photo) return { why: 'That photo isn\'t on the product any more.' }
  return { kit: { ...row, partnerSlug: row.partnerSlug, photo } }
}
export type KitNow = Extract<Awaited<ReturnType<typeof kitNow>>, { kit: unknown }>['kit']
export const kitBytes = (photoId: string) => readGuestPhoto(photoId, OWN_PHOTO_WIDTHS.at(-1)!)
