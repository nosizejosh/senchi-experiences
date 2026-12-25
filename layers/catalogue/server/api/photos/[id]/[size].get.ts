import { getAuthSession } from '~~/server/utils/auth'
import { readGuestPhoto } from '../../../../../files/server/utils/guestPhoto'
import { OWN_PHOTO_WIDTHS } from '../../../../shared/utils/photos'
import { photoAudience } from '../../../utils/listingPhotos'

/**
 * GET /api/photos/:id/:width.webp — a photo a partner uploaded (#744, D324),
 * always the WebP we drew. Guests see it while a product on sale shows it;
 * before that, only the partner, the host it was sent to and sys-admins.
 * Everyone else, a width we don't keep and no such photo get the same 404.
 */
export default defineEventHandler(async (event) => {
  const missing = () => {
    // Not kept by anything in between: it may go on sale in a minute
    setHeader(event, 'cache-control', 'no-store')
    return createError({ statusCode: 404, statusMessage: 'Photo not found' })
  }
  const id = String(getRouterParam(event, 'id') ?? '')
  const width = OWN_PHOTO_WIDTHS.find(w => getRouterParam(event, 'size') === `${w}.webp`)
  if (!UUID.test(id) || !width) throw missing()
  const audience = await photoAudience(id, async () => (await getAuthSession(event).catch(() => null))?.user ?? null)
  if (!audience) throw missing()
  const etag = `"${id}-${width}"`
  // The picture at an address never changes, but it can come off sale: guests' browsers ask again after an hour, staff's each time
  setHeaders(event, { 'cache-control': audience === 'public' ? 'public, max-age=3600' : 'private, no-cache', etag, 'x-content-type-options': 'nosniff' })
  if (getHeader(event, 'if-none-match') === etag) return sendNoContent(event, 304)
  const bytes = await readGuestPhoto(id, width)
  if (!bytes) throw missing()
  setHeader(event, 'content-type', 'image/webp')
  return bytes
})
