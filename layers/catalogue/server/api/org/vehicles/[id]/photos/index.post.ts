import { allowRequest } from '~~/server/utils/rateLimit'
import { readOnePhoto } from '~~/layers/files/server/utils/photoUpload'
import { LISTING_PHOTO_MAX_BYTES, LISTING_PHOTO_WORDS } from '../../../../../../shared/utils/listingPhoto'

/** POST /api/org/vehicles/:id/photos?slug= — one photo of a car, drawn again by the server (#1118, D324). Its owners and admins */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireFleet(event, { write: 'photos' })
  const id = routeId(event)
  await vehicleThere(org, id)
  if (!allowRequest(`vehicle-photo:${org.id}`, 60, 600_000)) throw createError({ statusCode: 429, statusMessage: LISTING_PHOTO_WORDS.often })
  return await addVehiclePhoto(org, id, await readOnePhoto(event, LISTING_PHOTO_MAX_BYTES, LISTING_PHOTO_WORDS), user.id)
})
