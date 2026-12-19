import { and, eq } from 'drizzle-orm'
import { memoryHeart, memoryItem } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest } from '~~/server/utils/rateLimit'
import { MEMORY_WORDS } from '../../../../shared/utils/memories'
import { MemoryRefused, destroyMemory } from '../../../utils/destroyMemory'
import { albumItem, requireAlbum } from '../../../utils/memoryData'
import { memoryStorage } from '../../../utils/memoryStore'

const DOES = ['heart', 'unheart', 'hide', 'unhide', 'remove'] as const
type Do = typeof DOES[number]

/**
 * POST /api/memories/:code/act — { do, item } (#133, D210), with the album
 * key in `x-memory-key`:
 * - heart, unheart: any member, once each.
 * - hide (Not in our story): any member, on any item; unhide: the member who
 *   set it, or an organiser (403 for anyone else, with the reason).
 * - remove: the member who added it, or an organiser (403 otherwise), for
 *   good, through destroyMemory() alone: both stored copies and the row.
 *   The photographer's set is theirs to take back alone (403, #587).
 * 120 a minute per member.
 */
export default defineEventHandler(async (event) => {
  const a = await requireAlbum(event, { write: true })
  if (!allowRequest(`memories-act:${a.me.id}`, 120, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const body = (await readBody(event).catch(() => null)) as { do?: string, item?: string } | null
  const what = DOES.find(d => d === body?.do) as Do | undefined
  if (!what) throw createError({ statusCode: 400, statusMessage: 'Unknown action' })
  const item = await albumItem(a.group.id, String(body?.item ?? ''))
  const db = getAdminDB()
  const organiser = a.me.role === 'organiser'

  if (what === 'heart') {
    await db.insert(memoryHeart).values({ itemId: item.id, memberId: a.me.id }).onConflictDoNothing()
  }
  else if (what === 'unheart') {
    await db.delete(memoryHeart).where(and(eq(memoryHeart.itemId, item.id), eq(memoryHeart.memberId, a.me.id)))
  }
  else if (what === 'hide') {
    // Already hidden: whoever set it stays the one who may undo it
    if (!item.hiddenFromStory) await db.update(memoryItem).set({ hiddenFromStory: true, hiddenBy: a.me.id }).where(and(eq(memoryItem.id, item.id), eq(memoryItem.hiddenFromStory, false)))
  }
  else if (what === 'unhide') {
    if (item.hiddenFromStory && !organiser && item.hiddenBy !== a.me.id) throw createError({ statusCode: 403, statusMessage: MEMORY_WORDS.notYourMark })
    await db.update(memoryItem).set({ hiddenFromStory: false, hiddenBy: null }).where(eq(memoryItem.id, item.id))
  }
  else {
    try {
      await destroyMemory(item, { member: a.me.id, role: a.me.role }, await memoryStorage())
    }
    catch (err) {
      if (err instanceof MemoryRefused) throw createError({ statusCode: err.statusCode, statusMessage: item.shelf === 'partner' ? err.message : MEMORY_WORDS.notYours })
      throw err
    }
  }
  return { ok: true }
})
