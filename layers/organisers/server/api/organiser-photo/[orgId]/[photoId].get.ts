import { organiserPhoto } from '../../../utils/organiserData'

/**
 * GET /api/organiser-photo/:orgId/:photoId — an organiser's photo (#892,
 * D415): public while their page is live; before that, and while they're
 * paused, only for them and sys-admins. Everything else is the same 404.
 */
export default defineEventHandler(async (event) => {
  const p = await organiserPhoto(event, String(getRouterParam(event, 'orgId') ?? ''), String(getRouterParam(event, 'photoId') ?? ''))
  // Not kept long: a pause closes the photo with the page
  setHeaders(event, { 'content-type': 'image/webp', 'x-content-type-options': 'nosniff', 'cache-control': p.live ? 'public, max-age=300' : 'private, no-store' })
  return p.bytes
})
