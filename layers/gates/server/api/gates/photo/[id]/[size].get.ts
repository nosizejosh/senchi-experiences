import { readGuestPhoto } from '../../../../../../files/server/utils/guestPhoto'
import { UUID } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { GATE_PHOTO_WIDTHS } from '../../../../../shared/utils/gate'
import { gatePhotoSealed } from '../../../../utils/gatePhoto'
import { gatePhotoOpen } from '../../../../utils/gates'

/**
 * GET /api/gates/photo/:id/:width.webp — a gate's photo, always the one we
 * drew (#1307, D484). Anybody sees it while a public link shows it; otherwise
 * only an address sealed for somebody whose booking, link or sign-in was
 * checked. Everyone else, and no such photo, get the same 404.
 */
export default defineEventHandler(async (event) => {
  const missing = () => {
    setHeader(event, 'cache-control', 'no-store')
    return createError({ statusCode: 404, statusMessage: 'Photo not found' })
  }
  const id = String(getRouterParam(event, 'id') ?? '').toLowerCase()
  const width = GATE_PHOTO_WIDTHS.find(w => getRouterParam(event, 'size') === `${w}.webp`)
  if (!UUID.test(id) || !width) throw missing()
  const sealed = gatePhotoSealed(id, getQuery(event).s)
  if (!sealed && !(await gatePhotoOpen(id))) throw missing()
  const etag = `"${id}-${width}"`
  setHeaders(event, { 'cache-control': sealed ? 'private, max-age=3600' : 'public, max-age=3600', etag, 'x-content-type-options': 'nosniff' })
  if (getHeader(event, 'if-none-match') === etag) return sendNoContent(event, 304)
  const bytes = await readGuestPhoto(id, width)
  if (!bytes) throw missing()
  setHeader(event, 'content-type', 'image/webp')
  return bytes
})
