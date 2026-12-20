import { Buffer } from 'node:buffer'
import { and, eq, sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { memoryItem } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { orgFileStorage } from '../../../files/server/utils/orgFiles'
import { planStops } from '../../../groups/server/utils/groupData'
import { CLIENT_ID, CLIP_MAX_BYTES, CLIP_MAX_SECONDS, GROUP_MAX_ITEMS, MEMBER_MAX_ITEMS, PARTNER_MAX_ITEMS, MEMORY_EXT, MEMORY_WORDS, PHOTO_MAX_BYTES, SMALL_MAX_BYTES, isoMediaSeconds, kindOf, scrubMemory, sniffMemoryType, stopAt, takenTime, type MemoryType } from '../../shared/utils/memories'
import type { Album } from './memoryData'
import { itemCounts } from './memoryData'

/**
 * Keeping an album item (#133, D208, D209): the files layer's private store
 * and its rules (D165: through the server only, never a public or signed
 * link; the local folder refused on Railway), its own table and keys under
 * memories/<group id>/. Not the `file` table: that is an organisation's and
 * its owners list it (D164).
 */
export const memoryStorage = () => orgFileStorage()

const refuse = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })

export interface NewItem {
  clientId: string
  file: Uint8Array
  small: Uint8Array | null
  takenAt: unknown
  seconds: unknown
  width: unknown
  height: unknown
}

const whole = (v: unknown, max: number) => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) && n > 0 && n <= max ? n : null
}

/** What an item is, or why it's refused: by its bytes, its size and, for a clip, its own length (D209) */
export function checkItem(n: Pick<NewItem, 'file' | 'small' | 'seconds'>): { type: MemoryType, kind: 'photo' | 'clip', seconds: number | null, smallType: 'image/jpeg' | 'image/webp' | null } {
  const type = sniffMemoryType(n.file)
  if (!type) throw refuse(415, MEMORY_WORDS.type)
  const kind = kindOf(type)
  if (kind === 'photo' && n.file.length > PHOTO_MAX_BYTES) throw refuse(413, MEMORY_WORDS.photoSize)
  if (kind === 'clip' && n.file.length > CLIP_MAX_BYTES) throw refuse(413, MEMORY_WORDS.clipSize)
  let seconds: number | null = null
  if (kind === 'clip') {
    // The clip's own header where it has one (MP4, MOV); the phone's reading for WebM. Over 30 seconds is refused either way
    const own = type === 'video/webm' ? null : isoMediaSeconds(n.file)
    const told = Number(n.seconds)
    const s = own ?? (Number.isFinite(told) && told > 0 ? told : null)
    if (s == null) throw refuse(422, 'I couldn\'t read how long that clip is. Try another.')
    // Half a second's grace: phones round a 30-second clip either way
    if (s > CLIP_MAX_SECONDS + 0.5) throw refuse(413, MEMORY_WORDS.clipLong)
    seconds = Math.round(s)
  }
  let smallType: 'image/jpeg' | 'image/webp' | null = null
  if (n.small?.length) {
    const st = sniffMemoryType(n.small)
    if (n.small.length > SMALL_MAX_BYTES || (st !== 'image/jpeg' && st !== 'image/webp')) throw refuse(415, 'The small copy must be a JPEG or WebP under 400 KB')
    smallType = st
  }
  return { type, kind, seconds, smallType }
}

/**
 * Adds one item for this member: the same phone's retry of an item already
 * here answers that item (no duplicate, D209); over 60 for the member or 300
 * for the album is 409. The objects are stored first, then the row is added
 * under a lock on the album so two phones at once can't pass the limit; if
 * the row can't be added the objects are deleted again.
 */
export async function addItem(a: Album, n: NewItem, opts: { partner?: string } = {}) {
  // The photographer's set (#587): its own shelf and limit, never counted in the group's 300
  const limit = (c: { group: number, member: number }) => opts.partner
    ? (c.member >= PARTNER_MAX_ITEMS ? MEMORY_WORDS.partner : null)
    : c.member >= MEMBER_MAX_ITEMS ? MEMORY_WORDS.member : c.group >= GROUP_MAX_ITEMS ? MEMORY_WORDS.group : null
  if (!CLIENT_ID.test(n.clientId)) throw refuse(400, 'Send the item again from the album')
  const db = getAdminDB()
  const [again] = await db.select({ id: memoryItem.id }).from(memoryItem).where(and(eq(memoryItem.memberId, a.me.id), eq(memoryItem.clientId, n.clientId))).limit(1)
  if (again) return { id: again.id, again: true }
  const c = checkItem(n)
  const full = limit(await itemCounts(db, a.group.id, a.me.id))
  if (full) throw refuse(409, full)

  // Hidden details out here too, whatever the phone did (D243): a clip's location, a photo sent without redrawing
  const file = scrubMemory(c.type, n.file)
  const small = n.small?.length ? scrubMemory(c.smallType!, n.small) : null
  const now = new Date()
  const taken = takenTime(n.takenAt, a.group.onDate, now)
  const stop = stopAt(await planStops(a.group.plan, a.group.id), taken.toISOString())
  const storage = await memoryStorage()
  const id = uuidv7()
  const objectKey = `memories/${a.group.id}/${id}.${MEMORY_EXT[c.type]}`
  const smallKey = c.smallType ? `memories/${a.group.id}/${id}.t.${c.smallType === 'image/webp' ? 'webp' : 'jpg'}` : null
  await storage.upload(Buffer.from(file), objectKey, c.type)
  try {
    if (smallKey) await storage.upload(Buffer.from(small!), smallKey, c.smallType!)
    const added = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`memories:${a.group.id}`}))`)
      const [dup] = await tx.select({ id: memoryItem.id }).from(memoryItem).where(and(eq(memoryItem.memberId, a.me.id), eq(memoryItem.clientId, n.clientId))).limit(1)
      if (dup) return { id: dup.id, again: true }
      const full2 = limit(await itemCounts(tx, a.group.id, a.me.id))
      if (full2) throw refuse(409, full2)
      await tx.insert(memoryItem).values({
        id, groupId: a.group.id, memberId: a.me.id, kind: c.kind, stop, takenAt: taken, seconds: c.seconds,
        width: whole(n.width, 10_000), height: whole(n.height, 10_000), size: file.length, type: c.type,
        objectKey, smallKey, clientId: n.clientId,
        ...opts.partner ? { shelf: 'partner', supplierOrganizationId: opts.partner } : {}
      })
      return { id, again: false }
    })
    if (added.again) {
      await storage.delete(objectKey).catch(() => {})
      if (smallKey) await storage.delete(smallKey).catch(() => {})
    }
    return added
  }
  catch (err) {
    // No row, no objects
    await storage.delete(objectKey).catch(() => {})
    if (smallKey) await storage.delete(smallKey).catch(() => {})
    throw err
  }
}
