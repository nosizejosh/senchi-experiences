import { and, eq } from 'drizzle-orm'
import { partnerListing, product } from '~~/server/database/schema'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { addListingPhoto } from '../../../catalogue/server/utils/listingPhotos'
import type { ProductPhoto } from '../../../catalogue/shared/utils/photos'
import { readFieldPhoto } from '../../../files/server/utils/fieldPhoto'
import { photoChoiceProblem, type PhotoChoice } from '../../shared/utils/verifyPhotos'
import { VERIFY_RULES } from '../../shared/utils/verifyRules'
import type { FieldTx } from './prospects'
import { act, photosFor } from './verify'

/**
 * A pack's photos on the draft product it became (#1266, D490). Each is drawn
 * again as a listing's own (`addListingPhoto()`, D324) and put on the product
 * together with what it shows; the scout's copies stay where only sys-admins
 * and the scout can open them. Only on a draft with no photos yet: from then
 * on they are Catalogue's. All of those chosen go on or none does, so the
 * cover is the one they chose and a second try has nothing half done to meet.
 */
export interface PhotosPut { on: number, /** The ones that couldn't be used, and why: then none went on. `id` null: none of them */ missed: Array<{ id: string | null, why: string }> }
const refuse = (statusCode: number, statusMessage: string, data?: Record<string, unknown>) => createError({ statusCode, statusMessage, data })

/** Whether they may go on now, under the pack's lock: looked at before any is drawn, and again as they go on */
async function mayPut(tx: FieldTx, { r, orgId }: { r: { productId: string | null, prospectId: string }, orgId: string }, chosen: PhotoChoice[], most: number) {
  if (!r.productId) throw refuse(409, 'Make its draft product first.')
  const [p] = await tx.select({ id: product.id, status: product.status, photos: product.photos }).from(product).where(eq(product.id, r.productId)).for('update').limit(1)
  const [l] = await tx.select().from(partnerListing).where(and(eq(partnerListing.productId, r.productId), eq(partnerListing.kind, 'new'))).limit(1)
  if (!p || !l) throw refuse(409, 'Its product wasn\'t made here. Add photos to it in Catalogue.')
  if (p.status !== 'draft' || p.photos?.length) throw refuse(409, p.photos?.length ? 'It has photos already. Change them in Catalogue.' : 'It isn\'t a draft any more. Add photos to it in Catalogue.', { reason: 'moved' })
  const problem = photoChoiceProblem(chosen, (await photosFor(tx, orgId, r.prospectId)).photos, most)
  if (problem) throw refuse(422, problem)
  return { listing: l, productId: p.id, at: { organizationId: orgId, prospectId: r.prospectId } }
}

export async function putPhotos(by: string, id: string, chosen: PhotoChoice[]): Promise<PhotosPut> {
  const rules = await rulesNow(VERIFY_RULES)
  if (rules.photos !== 'on') throw refuse(409, 'A pack\'s photos aren\'t offered now. It is a setting under Packs to check.')
  if (!chosen.length) throw refuse(422, 'Choose a photo.')
  const { listing, at } = await act(by, id, ['passed'], async (tx, x) => await mayPut(tx, x, chosen, rules.mostPhotos))
  // Drawn and stored with nothing locked, one at a time: each is four pictures
  const photos: ProductPhoto[] = []
  const missed: PhotosPut['missed'] = []
  for (const c of chosen) {
    try {
      const bytes = await readFieldPhoto({ ...at, id: c.id })
      if (!bytes) { missed.push({ id: c.id, why: 'It isn\'t in the store. Ask the scout for it again.' }); continue }
      photos.push({ src: (await addListingPhoto(listing, bytes, by)).src, alt: c.alt.trim() })
    }
    catch (e) {
      const said = e as { statusCode?: number, statusMessage?: string }
      if (!said.statusCode) console.error(`[verify] a pack's photo wasn't drawn: ${String((e as Error)?.message ?? e).split('\n')[0]!.slice(0, 160)}`)
      missed.push({ id: c.id, why: said.statusCode && said.statusMessage ? said.statusMessage : 'It couldn\'t be kept. Try it again in a minute.' })
    }
  }
  if (missed.length) return { on: 0, missed }
  // What was drawn and doesn't go on is swept with any other upload nothing names (sweepListingPhotos())
  await act(by, id, ['passed'], async (tx, x) => {
    const { productId, listing: now } = await mayPut(tx, x, chosen, rules.mostPhotos)
    await tx.update(product).set({ photos }).where(eq(product.id, productId))
    await tx.update(partnerListing).set({ details: { ...now.details, photos } }).where(eq(partnerListing.id, listing.id))
    await trace({ action: 'prospect.photos_listed', subject: { type: 'field_prospect', id: x.r.prospectId }, userId: by, facts: { photos: photos.length, item: productId } }, tx)
  })
  return { on: photos.length, missed }
}
