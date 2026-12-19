import { and, eq } from 'drizzle-orm'
import { memoryReminder } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireAlbum } from '../../../utils/memoryData'

/**
 * DELETE /api/memories/:code/remind — turn the anniversary note off for this
 * phone (#133, D211): { endpoint }, the album key in `x-memory-key`. The
 * push address is deleted, not kept.
 */
export default defineEventHandler(async (event) => {
  const a = await requireAlbum(event, { write: true })
  const body = (await readBody(event).catch(() => null)) as { endpoint?: unknown } | null
  await getAdminDB().delete(memoryReminder).where(and(eq(memoryReminder.memberId, a.me.id), eq(memoryReminder.endpoint, String(body?.endpoint ?? ''))))
  return { on: false }
})
