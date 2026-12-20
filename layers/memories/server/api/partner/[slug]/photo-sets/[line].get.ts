import { partnerItems, requirePhotoSet } from '../../../../utils/memoryPartner'
import { albumGroupById, albumRules } from '../../../../utils/memoryData'
import { albumLimitsOf, MEMORY_DEFAULTS } from '../../../../../shared/utils/memoryLimits'

/** GET /api/partner/:slug/photo-sets/:line — one trip's set: the photographer's own photos and clips, nobody else's (#587) */
export default defineEventHandler(async (event) => {
  const { access, set, groupId } = await requirePhotoSet(event)
  // The album's own limits (#662, D276): its set's size, and what the phone checks before sending
  const g = await albumGroupById(groupId)
  const limits = albumLimitsOf(g ? await albumRules(g) : MEMORY_DEFAULTS)
  return { set, canChange: access.canAnswer, limits, items: (await partnerItems(groupId, access.org.id)).map(i => ({ ...i, takenAt: i.takenAt.toISOString() })) }
})
