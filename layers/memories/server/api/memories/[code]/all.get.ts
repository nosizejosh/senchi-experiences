import { Readable } from 'node:stream'
import { and, asc, eq } from 'drizzle-orm'
import { memoryItem } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { allowRequest } from '~~/server/utils/rateLimit'
import { MEMORY_EXT, type MemoryType } from '../../../../shared/utils/memories'
import { requireAlbum } from '../../../utils/memoryData'
import { memoryStorage } from '../../../utils/memoryStore'
import { memoryParts, zipStream } from '../../../utils/zip'

/**
 * GET /api/memories/:code/all — Save everything (#133, D210): every photo
 * and clip this member can see, at its stored size, in one zip (a big album
 * in parts of 2 GB: `?part=2`; `?count=1` answers how many parts). The album
 * key in the header or the album's cookie, so a plain link can download it.
 * `?shelf=partner` saves the photographer's set alone (Save the set, #587).
 * The album is unchanged. Audited with the count, never the content.
 * 6 a minute per member.
 */
export default defineEventHandler(async (event) => {
  const a = await requireAlbum(event)
  // Save the set (#587): `?shelf=partner` is the photographer's set alone; otherwise the group's own
  const shelf = getQuery(event).shelf === 'partner' ? 'partner' : 'group'
  const items = await getAdminDB().select({ id: memoryItem.id, type: memoryItem.type, size: memoryItem.size, takenAt: memoryItem.takenAt, objectKey: memoryItem.objectKey })
    .from(memoryItem).where(and(eq(memoryItem.groupId, a.group.id), eq(memoryItem.shelf, shelf))).orderBy(asc(memoryItem.takenAt), asc(memoryItem.id))
  const parts = memoryParts(items)
  if (getQuery(event).count === '1') return { parts: Math.max(parts.length, 1), items: items.length }
  if (!allowRequest(`memories-all:${a.me.id}`, 6, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many downloads at once. Try again in a minute.' })
  }
  const n = Math.max(1, Math.floor(Number(getQuery(event).part ?? 1)) || 1)
  const part = parts[n - 1] ?? []
  if (n > 1 && !part.length) throw createError({ statusCode: 404, statusMessage: 'No such part' })
  const storage = await memoryStorage()
  const name = `${shelf === 'partner' ? 'photographer' : 'memories'}-${a.group.onDate}${parts.length > 1 ? `-part-${n}-of-${parts.length}` : ''}.zip`
  setHeaders(event, {
    'content-type': 'application/zip',
    'content-disposition': `attachment; filename="${name}"`,
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff'
  })
  await logAuditEvent({ category: 'memories', action: 'memory_saved_all', targetType: 'memory_member', targetId: a.me.id, status: 'success', details: JSON.stringify({ group: a.group.id, shelf, part: n, items: part.length }) })
  const entries = part.map((i, k) => ({
    name: `${String(k + 1).padStart(3, '0')}-${i.takenAt.toISOString().slice(0, 16).replace(':', '')}.${MEMORY_EXT[i.type as MemoryType] ?? 'bin'}`,
    at: i.takenAt,
    read: () => storage.read(i.objectKey)
  }))
  return sendStream(event, Readable.from(zipStream(entries)))
})
