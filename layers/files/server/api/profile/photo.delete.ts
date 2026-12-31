import { requireAuth } from '~~/server/utils/auth'
import { trace } from '~~/layers/activity/server/utils/trace'
import { setStaffPhoto } from '../../utils/staffPhoto'

/** DELETE /api/profile/photo — takes your own profile photo off and deletes it (#501, D296): your initials show again */
export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  setHeader(event, 'cache-control', 'private, no-store')
  await setStaffPhoto(user.id, null)
  await trace({ action: 'profile.photo_removed', userId: user.id, subject: { type: 'user', id: user.id } })
  return { image: null }
})
