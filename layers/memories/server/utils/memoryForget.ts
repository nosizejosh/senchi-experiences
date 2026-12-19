import { and, count, eq, inArray } from 'drizzle-orm'
import { memoryItem, memoryMember } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { destroyMemory } from './destroyMemory'
import { memoryStorage } from './memoryStore'

/**
 * Forgetting a guest in their albums (#589, D259), for System → Guests and
 * data. A guest is found by phone through the plans they joined (D231), so
 * the album members here are those of these group members. Counts only:
 * nothing here reads or returns an item's content or a person's name.
 */

/** How many photos and clips each of these group members added to their trips' albums */
export async function albumItemsAdded(groupMemberIds: string[]): Promise<Map<string, number>> {
  if (!groupMemberIds.length) return new Map()
  const rows = await getAdminDB().select({ groupMemberId: memoryMember.groupMemberId, n: count(memoryItem.id) })
    .from(memoryMember).innerJoin(memoryItem, eq(memoryItem.memberId, memoryMember.id))
    .where(inArray(memoryMember.groupMemberId, groupMemberIds)).groupBy(memoryMember.groupMemberId)
  return new Map(rows.map(r => [r.groupMemberId!, Number(r.n)]))
}

/** How many photos and clips a surprise's guest of honour added to each of these plans' albums (D258, D266) */
export async function honourItemsAdded(groupIds: string[]): Promise<Map<string, number>> {
  if (!groupIds.length) return new Map()
  const rows = await getAdminDB().select({ groupId: memoryMember.groupId, n: count(memoryItem.id) })
    .from(memoryMember).innerJoin(memoryItem, eq(memoryItem.memberId, memoryMember.id))
    .where(and(inArray(memoryMember.groupId, groupIds), eq(memoryMember.honour, true))).groupBy(memoryMember.groupId)
  return new Map(rows.map(r => [r.groupId, Number(r.n)]))
}

/**
 * Their part of every album (D259): each photo and clip they added goes
 * through destroyMemory() (both stored copies, then the row, audited with
 * ids and the sys-admin), then their album member row, and with it their
 * hearts, every phone's album key and the anniversary note's push address.
 * Run before the rest of forgetting: if the store refuses an item this
 * throws and nothing else is forgotten yet; what is gone stays gone, so a
 * new search (with the smaller count) and forget finish the job.
 */
export async function forgetAlbumPeople(groupMemberIds: string[], by: { userId: string }, honourOf: string[] = []) {
  if (!groupMemberIds.length && !honourOf.length) return { items: 0, people: 0 }
  const db = getAdminDB()
  // The group members found by phone, and the guest of honour of each surprise found by its number's keyed hash (D266)
  const people = [
    ...groupMemberIds.length ? await db.select({ id: memoryMember.id }).from(memoryMember).where(inArray(memoryMember.groupMemberId, groupMemberIds)) : [],
    ...honourOf.length ? await db.select({ id: memoryMember.id }).from(memoryMember).where(and(inArray(memoryMember.groupId, honourOf), eq(memoryMember.honour, true))) : []
  ]
  if (!people.length) return { items: 0, people: 0 }
  const ids = people.map(p => p.id)
  const items = await db.select().from(memoryItem).where(inArray(memoryItem.memberId, ids))
  const storage = items.length ? await memoryStorage() : null
  for (const it of items) await destroyMemory(it, { forgotten: by.userId }, storage!)
  // Hearts, keys and reminders go with the row (cascade); marks they set stay, unattributed (set null)
  await db.delete(memoryMember).where(inArray(memoryMember.id, ids))
  return { items: items.length, people: ids.length }
}
