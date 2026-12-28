import { and, eq, inArray } from 'drizzle-orm'
import { member, user as userTable } from '~~/server/database/schema'
import { requireAuth } from '~~/server/utils/auth'
import { getAdminDB } from '~~/server/utils/db-admin'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { onTheTeam } from '~~/server/utils/teamGate'
import { staffPhotoAddress, staffPhotoKey } from '../../../../../shared/utils/staffPhoto'
import { orgFileStorage } from '../../../../utils/orgFiles'

/**
 * GET /api/people/:userId/photo/:photoId — a teammate's profile photo (#501,
 * D296): yourself, someone in an organisation you're in, or anyone for a
 * sys-admin. Signed out 401; everyone else, a replaced photo and no such
 * person the same 404. Only the address the person's record holds now is
 * served, always as the WebP we drew.
 */
export default defineEventHandler(async (event) => {
  const viewer = await requireAuth(event)
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Photo not found' })
  const userId = String(getRouterParam(event, 'userId') ?? '')
  const address = staffPhotoAddress(userId, String(getRouterParam(event, 'photoId') ?? ''))
  const key = staffPhotoKey(address)
  if (!key) throw notFound()
  const db = getAdminDB()
  if (viewer.id !== userId && !isSystemAdmin(viewer.role)) {
    const mine = db.select({ id: member.organizationId }).from(member).where(and(eq(member.userId, viewer.id), onTheTeam))
    const [shared] = await db.select({ id: member.id }).from(member).where(and(eq(member.userId, userId), inArray(member.organizationId, mine))).limit(1)
    if (!shared) throw notFound()
  }
  const [row] = await db.select({ image: userTable.image }).from(userTable).where(eq(userTable.id, userId)).limit(1)
  if (row?.image !== address) throw notFound()
  // The browser asks again each time, so signing out, or a photo taken off, ends it at once; the same photo isn't sent twice
  setHeaders(event, { 'cache-control': 'private, no-cache', 'etag': `"${key.split('/').pop()}"` })
  if (getHeader(event, 'if-none-match') === `"${key.split('/').pop()}"`) return sendNoContent(event, 304)
  const bytes = await (await orgFileStorage()).read(key)
  if (!bytes) throw notFound()
  setHeaders(event, {
    'content-type': 'image/webp',
    'x-content-type-options': 'nosniff'
  })
  return bytes
})
