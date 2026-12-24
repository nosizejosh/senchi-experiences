import { and, eq, isNull } from 'drizzle-orm'
import { memoryInvite, memoryMember } from '~~/server/database/schema'
import type { getAdminDB } from '~~/server/utils/db-admin'

type Tx = Pick<ReturnType<typeof getAdminDB>, 'update' | 'delete'>

/**
 * A plan stops being a surprise (organisers turn it off, D180; D160's
 * forgetting at 60 days (by default); Guests and data forgetting it, D266): its unused
 * invites to the album end, and whoever came in as the guest of honour stays
 * in the album as an ordinary member credited "a friend" (D258). So a new
 * surprise on the same plan starts with no invites and no guest of honour,
 * and never inherits the last one's photos.
 */
export async function endSurpriseInAlbum(tx: Tx, groupId: string) {
  await tx.delete(memoryInvite).where(and(eq(memoryInvite.groupId, groupId), isNull(memoryInvite.usedAt)))
  await tx.update(memoryMember).set({ honour: false }).where(and(eq(memoryMember.groupId, groupId), eq(memoryMember.honour, true)))
}
