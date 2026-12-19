import { partnerPhotoSets, requirePhotographer } from '../../../../utils/memoryPartner'

/**
 * GET /api/partner/:slug/photo-sets — the photographer's trips (#587, D208):
 * each stop of theirs that delivers photos to a group's album, with the
 * booking code, the stop, when the album opens and ends, and how many of
 * their photos are in it. Never the group's photos, names or link.
 */
export default defineEventHandler(async (event) => {
  const access = await requirePhotographer(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { sets: await partnerPhotoSets(access.org.id), canChange: access.canAnswer }
})
