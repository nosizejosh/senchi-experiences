import { requireAuth } from '~~/server/utils/auth'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { setStaffPhoto } from '../../utils/staffPhoto'

/** DELETE /api/profile/photo — takes your own profile photo off and deletes it (#501, D298): your initials show again */
export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  setHeader(event, 'cache-control', 'private, no-store')
  await setStaffPhoto(user.id, null)
  await logAuditEvent({ userId: user.id, category: 'user', action: 'profile.photo_removed', targetType: 'user', targetId: user.id, status: 'success' })
  return { image: null }
})
