import { MemoryRefused, destroyMemory } from '../../../../../../utils/destroyMemory'
import { memoryStorage } from '../../../../../../utils/memoryStore'
import { partnerItem, requirePhotoSet } from '../../../../../../utils/memoryPartner'

/**
 * DELETE /api/partner/:slug/photo-sets/:line/items/:id — the photographer
 * takes back one of their own (#587, D208): for good, through destroyMemory()
 * (both stored copies, then the row; audited with ids). Owners and admins;
 * only their own items (another's is 404). Works until the album ends.
 */
export default defineEventHandler(async (event) => {
  const { access, groupId } = await requirePhotoSet(event, { write: true })
  const item = await partnerItem(groupId, access.org.id, getRouterParam(event, 'id') ?? '')
  try {
    return await destroyMemory(item, { partner: access.org.id, user: access.user.id }, await memoryStorage())
  }
  catch (err) {
    if (err instanceof MemoryRefused) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
