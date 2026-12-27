import { requireAuth } from '~~/server/utils/auth'
import { allowRequest } from '~~/server/utils/rateLimit'
import { ORGANISER_PHOTO_MAX_BYTES } from '../../../shared/utils/organisers'
import { organisersOn, setOrganiserPhoto } from '../../utils/organiserData'

/**
 * POST /api/organiser/photo — an organiser's own photo (#892, D415):
 * multipart, one JPEG, PNG or WebP told by its bytes (415), up to 5 MB (413),
 * 10 an hour. Kept as a square we draw, without its hidden data, and shown to
 * nobody but them and 82Brands until their page is approved.
 */
export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  setHeader(event, 'cache-control', 'private, no-store')
  if (!await organisersOn()) throw createError({ statusCode: 403, statusMessage: 'Organisers aren\'t open yet.' })
  if (!allowRequest(`organiser-photo:${user.id}`, 10, 3_600_000)) throw createError({ statusCode: 429, statusMessage: 'You\'ve changed it a few times just now. Try again in an hour.' })
  const big = () => createError({ statusCode: 413, statusMessage: 'That photo is too big. Choose a smaller one.' })
  // Refused before it is read when it doesn't say its size, or says a big one
  const size = Number(getHeader(event, 'content-length') ?? Number.NaN)
  if (!(size <= ORGANISER_PHOTO_MAX_BYTES + 64 * 1024)) throw big()
  const files = ((await readMultipartFormData(event)) ?? []).filter(p => p.filename && p.data?.length)
  if (files.length !== 1) throw createError({ statusCode: 400, statusMessage: 'Choose one photo.' })
  if (files[0]!.data.length > ORGANISER_PHOTO_MAX_BYTES) throw big()
  return await setOrganiserPhoto(user.id, files[0]!.data)
})
