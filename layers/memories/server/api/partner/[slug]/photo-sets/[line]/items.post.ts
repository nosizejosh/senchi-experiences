import { allowRequest } from '~~/server/utils/rateLimit'
import { SMALL_MAX_BYTES } from '../../../../../../shared/utils/memories'
import { MB, albumLimitsOf, limitWords } from '../../../../../../shared/utils/memoryLimits'
import { albumRules } from '../../../../../utils/memoryData'
import { addItem } from '../../../../../utils/memoryStore'
import { partnerAlbum, requirePhotoSet } from '../../../../../utils/memoryPartner'

/**
 * POST /api/partner/:slug/photo-sets/:line/items — the photographer adds one
 * photo or clip to their set (#587, D208), on its own shelf: the same form
 * and checks as a guest's (told by its bytes, the album's sizes and clip
 * length, hidden details stripped, a retry with the same `clientId` answers
 * the same item), up to the album's set limit (200 by default, #662). Owners and admins; while the
 * album is open (409 before or after). 120 a minute per partner.
 */
export default defineEventHandler(async (event) => {
  const { access, set, groupId } = await requirePhotoSet(event, { write: true })
  if (!allowRequest(`memories-partner-add:${access.org.id}`, 120, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many at once. Wait a minute and the rest will follow.' })
  }
  if (!set.booked) throw createError({ statusCode: 409, statusMessage: 'This stop was cancelled, so you can\'t add to its set. You can still take yours back.' })
  const album = await partnerAlbum(groupId, access.org.id)
  // Refuse a big body before reading it: the album's own sizes (#662, D276)
  const l = albumLimitsOf(await albumRules(album.group))
  if (Number(getHeader(event, 'content-length') ?? 0) > Math.max(l.clipMb, l.photoMb) * MB + SMALL_MAX_BYTES + 64 * 1024) {
    throw createError({ statusCode: 413, statusMessage: `${limitWords(l).clipSize}.` })
  }
  const parts = (await readMultipartFormData(event)) ?? []
  const field = (name: string) => parts.find(p => p.name === name && !p.filename)?.data.toString('utf8').slice(0, 100) ?? ''
  const file = parts.find(p => p.name === 'file' && p.data?.length)
  if (!file) throw createError({ statusCode: 400, statusMessage: 'Choose a photo or clip' })
  const small = parts.find(p => p.name === 'small' && p.data?.length) ?? null
  const r = await addItem(album, {
    clientId: field('clientId'),
    file: new Uint8Array(file.data),
    small: small ? new Uint8Array(small.data) : null,
    takenAt: field('takenAt') || null,
    seconds: field('seconds'),
    width: field('width'),
    height: field('height')
  }, { partner: access.org.id })
  setResponseStatus(event, r.again ? 200 : 201)
  return r
})
