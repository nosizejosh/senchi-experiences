import { requireAuth } from '~~/server/utils/auth'
import { scoutsFor } from '../../utils/scoutAccess'

/** GET /api/scout/me — whether the person signed in is a scout, and where their screens are (#1102). Nothing else about anyone */
export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { slug: await scoutsFor(user.id) }
})
