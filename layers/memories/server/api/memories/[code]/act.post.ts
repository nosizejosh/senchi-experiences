import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { memoryHeart, memoryItem } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest } from '~~/server/utils/rateLimit'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../../../activity/server/utils/trace'
import { mayAskPhotoUse, PHOTO_USE_VERSION } from '../../../../shared/utils/contentQueueYes'
import { CONTENT_QUEUE_RULES } from '../../../../shared/utils/contentQueueRules'
import { MEMORY_WORDS } from '../../../../shared/utils/memories'
import { stopContentFor } from '../../../utils/contentQueuePhotos'
import { MemoryRefused, destroyMemory } from '../../../utils/destroyMemory'
import { albumItem, requireAlbum } from '../../../utils/memoryData'
import { memoryStorage } from '../../../utils/memoryStore'

const DOES = ['heart', 'unheart', 'hide', 'unhide', 'remove', 'allow', 'take_back'] as const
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
 * - allow (#1101, D512): only the member who added the photo, for that photo:
 *   it may be used publicly. `words` is the version of the words they read
 *   and `ai` whether AI was used on it. Refused while the content queue is
 *   off, for a clip, the photographer's set, a photo marked Not in our story
 *   and a quiet occasion.
 * - take_back: the same member, at any time, whatever the switch says. That,
 *   and anyone's hide, takes what was written for the photo out of the queue.
 * 120 a minute per member.
 */
export default defineEventHandler(async (event) => {
  const a = await requireAlbum(event, { write: true })
  if (!allowRequest(`memories-act:${a.me.id}`, 120, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const body = (await readBody(event).catch(() => null)) as { do?: string, item?: string, words?: string, ai?: boolean } | null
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
    // Someone doesn't want it seen. An organiser may put it back in the story, but not in the queue: each lifts only their own no (D512)
    if (item.memberId !== a.me.id) await db.update(memoryItem).set({ publicNoBy: sql`array_append(array_remove(${memoryItem.publicNoBy}, ${a.me.id}::uuid), ${a.me.id}::uuid)` }).where(eq(memoryItem.id, item.id))
    const [stopped] = await db.update(memoryItem).set({ publicOkAt: null, publicOkWords: null, publicOkAi: false }).where(and(eq(memoryItem.id, item.id), isNotNull(memoryItem.publicOkAt))).returning({ id: memoryItem.id })
    await stopContentFor(item.id)
    if (stopped) await trace({ action: 'memory.public_stopped', level: 'platform', subject: { type: 'memory_item', id: item.id }, facts: { group: a.group.id, member: a.me.id } })
  }
  else if (what === 'unhide') {
    if (item.hiddenFromStory && !organiser && item.hiddenBy !== a.me.id) throw createError({ statusCode: 403, statusMessage: MEMORY_WORDS.notYourMark })
    await db.update(memoryItem).set({ hiddenFromStory: false, hiddenBy: null, publicNoBy: sql`array_remove(${memoryItem.publicNoBy}, ${a.me.id}::uuid)` }).where(eq(memoryItem.id, item.id))
  }
  else if (what === 'allow') {
    if (item.memberId !== a.me.id) throw createError({ statusCode: 403, statusMessage: MEMORY_WORDS.notYourYes })
    const { switch: on } = await rulesNow(CONTENT_QUEUE_RULES)
    if (!mayAskPhotoUse({ kind: item.kind, shelf: item.shelf, hidden: item.hiddenFromStory, stopped: item.publicNoBy.length > 0, mine: true, themeSlug: a.group.themeSlug, on: on === 'on' })) throw createError({ statusCode: 409, statusMessage: MEMORY_WORDS.cantAllow })
    // A page open since before the words changed: they read others
    if (body?.words !== PHOTO_USE_VERSION || typeof body.ai !== 'boolean') throw createError({ statusCode: 409, statusMessage: MEMORY_WORDS.readAgain })
    const [said] = await db.update(memoryItem).set({ publicOkAt: new Date(), publicOkWords: PHOTO_USE_VERSION, publicOkAi: body.ai })
      .where(and(eq(memoryItem.id, item.id), eq(memoryItem.hiddenFromStory, false), sql`cardinality(${memoryItem.publicNoBy}) = 0`, isNull(memoryItem.publicOkAt))).returning({ id: memoryItem.id })
    if (said) await trace({ action: 'memory.public_allowed', level: 'platform', subject: { type: 'memory_item', id: item.id }, facts: { group: a.group.id, member: a.me.id } })
  }
  else if (what === 'take_back') {
    if (item.memberId !== a.me.id) throw createError({ statusCode: 403, statusMessage: MEMORY_WORDS.notYourYes })
    const [was] = await db.update(memoryItem).set({ publicOkAt: null, publicOkWords: null, publicOkAi: false }).where(and(eq(memoryItem.id, item.id), isNotNull(memoryItem.publicOkAt))).returning({ id: memoryItem.id })
    await stopContentFor(item.id)
    if (was) await trace({ action: 'memory.public_taken_back', level: 'platform', subject: { type: 'memory_item', id: item.id }, facts: { group: a.group.id, member: a.me.id } })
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
