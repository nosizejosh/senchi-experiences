import { requireAuth } from '~~/server/utils/auth'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { allowRequest } from '~~/server/utils/rateLimit'
import { STAFF_PHOTO_MAX_BYTES, STAFF_PHOTO_WORDS } from '../../../shared/utils/staffPhoto'
import { readOnePhoto } from '../../utils/photoUpload'
import { drawStaffPhoto, setStaffPhoto } from '../../utils/staffPhoto'

/**
 * POST /api/profile/photo — your own profile photo (#501, D296). Signed in
 * (401), multipart, one JPEG, PNG or WebP told by its bytes (415), up to
 * 10 MB (413), 10 a minute. Drawn again as a 256-pixel square WebP and kept
 * in the private store; the photo it replaces is deleted. Always the
 * signed-in person's own: the request names nobody.
 */
export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  setHeader(event, 'cache-control', 'private, no-store')
  if (!allowRequest(`staff-photo:${user.id}`, 10, 60_000)) throw createError({ statusCode: 429, statusMessage: STAFF_PHOTO_WORDS.often })
  const image = await setStaffPhoto(user.id, await drawStaffPhoto(await readOnePhoto(event, STAFF_PHOTO_MAX_BYTES, STAFF_PHOTO_WORDS)))
  await logAuditEvent({ userId: user.id, category: 'user', action: 'profile.photo_set', targetType: 'user', targetId: user.id, status: 'success' })
  return { image }
})
