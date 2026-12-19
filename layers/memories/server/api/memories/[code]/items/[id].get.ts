import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { MEMORY_EXT, sniffMemoryType, type MemoryType } from '../../../../../shared/utils/memories'
import { albumItem, requireAlbum } from '../../../../utils/memoryData'
import { memoryStorage } from '../../../../utils/memoryStore'

/**
 * GET /api/memories/:code/items/:id — one item's bytes, for the album's
 * members only (#133, D208, D165): through the server, never a public or
 * signed link. The album key in the header or the album's cookie (an <img>
 * or <video> can't send a header, D241). `?small=1` is the wall's copy;
 * `?save=1` downloads it. A clip answers byte ranges (iPhones play a clip
 * only that way). No key 401; another album's key, or a removed item, 404.
 * Never cached, nosniff.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`memories-item:${clientIp(event)}`, 1200, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const a = await requireAlbum(event)
  const item = await albumItem(a.group.id, getRouterParam(event, 'id') ?? '')
  const q = getQuery(event)
  const small = q.small === '1'
  if (small && !item.smallKey) throw createError({ statusCode: 404, statusMessage: 'No small copy' })
  const bytes = await (await memoryStorage()).read(small ? item.smallKey! : item.objectKey)
  if (!bytes) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const type = small ? (sniffMemoryType(bytes) ?? 'image/jpeg') : item.type
  setHeaders(event, {
    'content-type': type,
    'x-content-type-options': 'nosniff',
    'cache-control': 'private, no-store',
    'accept-ranges': 'bytes',
    ...(q.save === '1' ? { 'content-disposition': `attachment; filename="memory-${item.takenAt.toISOString().slice(0, 10)}-${item.id.slice(-6)}.${MEMORY_EXT[type as MemoryType] ?? 'jpg'}"` } : {})
  })
  // Byte ranges: bytes=a-b, bytes=a-, bytes=-n (one range)
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(getHeader(event, 'range') ?? ''))
  if (range && (range[1] || range[2])) {
    const size = bytes.length
    let start = range[1] ? Number(range[1]) : size - Number(range[2])
    let end = range[1] && range[2] ? Number(range[2]) : size - 1
    start = Math.max(0, start)
    end = Math.min(size - 1, end)
    if (start > end || start >= size) {
      setResponseStatus(event, 416)
      setHeader(event, 'content-range', `bytes */${size}`)
      return ''
    }
    setResponseStatus(event, 206)
    setHeaders(event, { 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 })
    return bytes.subarray(start, end + 1)
  }
  setHeader(event, 'content-length', bytes.length)
  return bytes
})
