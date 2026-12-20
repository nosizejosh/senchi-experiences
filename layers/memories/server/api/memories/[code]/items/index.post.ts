import { allowRequest } from '~~/server/utils/rateLimit'
import { SMALL_MAX_BYTES } from '../../../../../shared/utils/memories'
import { MB, albumLimitsOf, limitWords } from '../../../../../shared/utils/memoryLimits'
import { albumRules, requireAlbum } from '../../../../utils/memoryData'
import { addItem } from '../../../../utils/memoryStore'

/**
 * POST /api/memories/:code/items — add one photo or clip (#133, D209).
 * Multipart: `file` (a photo the phone already made smaller, or a clip as
 * taken), `small` (the 320 px copy, optional), `clientId` (the phone's id
 * for it: a retry answers the same item), `takenAt`, and for a clip
 * `seconds`. The album key in `x-memory-key` (never the cookie alone).
 * Told by its bytes: JPEG, PNG, WebP or MP4, WebM, MOV, within the album's
 * limits (#662, D273; by default 10 MB a photo, 40 MB and 30 seconds a clip
 * by its own header where it has one, 60 a member, 300 an album).
 * 40 a minute per member. Answers { id, again }.
 */
export default defineEventHandler(async (event) => {
  const a = await requireAlbum(event, { write: true })
  if (!allowRequest(`memories-add:${a.me.id}`, 40, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many at once. Wait a minute and the rest will follow.' })
  }
  // Refuse a big body before reading it into memory (the form adds a little around the files)
  const l = albumLimitsOf(await albumRules(a.group))
  if (Number(getHeader(event, 'content-length') ?? 0) > Math.max(l.clipMb, l.photoMb) * MB + SMALL_MAX_BYTES + 64 * 1024) {
    throw createError({ statusCode: 413, statusMessage: limitWords(l).clipSize })
  }
  const parts = (await readMultipartFormData(event)) ?? []
  const field = (name: string) => parts.find(p => p.name === name && !p.filename)?.data.toString('utf8').slice(0, 100) ?? ''
  const file = parts.find(p => p.name === 'file' && p.data?.length)
  if (!file) throw createError({ statusCode: 400, statusMessage: 'Choose a photo or clip' })
  const small = parts.find(p => p.name === 'small' && p.data?.length) ?? null
  const r = await addItem(a, {
    clientId: field('clientId'),
    file: new Uint8Array(file.data),
    small: small ? new Uint8Array(small.data) : null,
    takenAt: field('takenAt') || null,
    seconds: field('seconds'),
    width: field('width'),
    height: field('height')
  })
  setResponseStatus(event, r.again ? 200 : 201)
  return r
})
