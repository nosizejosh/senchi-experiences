import { allowRequest } from '~~/server/utils/rateLimit'
import { readOnePhoto } from '../../../../../../../../files/server/utils/photoUpload'
import { LISTING_PHOTO_MAX_BYTES, LISTING_PHOTO_WORDS } from '../../../../../../../shared/utils/listingPhoto'

/**
 * POST /api/partner/:slug/listings/:id/photos — upload one photo for a
 * listing the partner is still writing (#744, D324): multipart, one JPEG, PNG
 * or WebP told by its bytes, up to 10 MB, drawn again by the server. Answers
 * its address; it is on the listing once the partner saves. Its owners and
 * admins.
 */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireListingAccess(event, { write: true })
  setHeader(event, 'cache-control', 'private, no-store')
  const l = await editableListing(org.id, routeId(event))
  if (!allowRequest(`listing-photo:${org.id}`, 30, 600_000)) throw createError({ statusCode: 429, statusMessage: LISTING_PHOTO_WORDS.often })
  return await addListingPhoto(l, await readOnePhoto(event, LISTING_PHOTO_MAX_BYTES, LISTING_PHOTO_WORDS), user.id)
})
