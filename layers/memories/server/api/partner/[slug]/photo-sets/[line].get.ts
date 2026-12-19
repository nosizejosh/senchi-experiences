import { partnerItems, requirePhotoSet } from '../../../../utils/memoryPartner'

/** GET /api/partner/:slug/photo-sets/:line — one trip's set: the photographer's own photos and clips, nobody else's (#587) */
export default defineEventHandler(async (event) => {
  const { access, set, groupId } = await requirePhotoSet(event)
  return { set, canChange: access.canAnswer, items: (await partnerItems(groupId, access.org.id)).map(i => ({ ...i, takenAt: i.takenAt.toISOString() })) }
})
