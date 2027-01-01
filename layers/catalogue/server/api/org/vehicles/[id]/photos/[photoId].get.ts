import { readGuestPhoto } from '~~/layers/files/server/utils/guestPhoto'
import { OWN_PHOTO_WIDTHS } from '../../../../../../shared/utils/photos'

/** GET /api/org/vehicles/:id/photos/:photoId?slug= — a car's photo, for its members and sys-admins until guests are shown cars (#1118, #1122); anything else the same 404 */
export default defineEventHandler(async (event) => {
  const { org } = await requireFleet(event)
  const photo = routeId(event, 'photoId')
  const width = OWN_PHOTO_WIDTHS.find(w => w === Number(getQuery(event).w)) ?? OWN_PHOTO_WIDTHS[0]
  const bytes = await isVehiclePhoto(org.id, photo) ? await readGuestPhoto(photo, width!) : null
  if (!bytes) throw createError({ statusCode: 404, statusMessage: 'Photo not found' })
  setHeaders(event, { 'content-type': 'image/webp', 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=3600' })
  return bytes
})
