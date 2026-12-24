import { eq } from 'drizzle-orm'
import { memoryItem } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import type { StorageProvider } from '~~/server/services/file/types'
import { mayDestroy, type DestroyBy } from '../../shared/utils/memories'

/**
 * The only code that deletes an album item (D210; a one-way door, D211,
 * docs/code/35-one-way-doors.md). Both stored objects go first, the full
 * size and the small copy, then the row (its hearts with it): if the row's
 * delete then fails, the same call, repeated, finishes the job, and a row is
 * never left pointing at nothing it could still serve. When the story comes
 * (Phase 2) it takes the item out of every story and link here too.
 *
 * Who may: the member who added it, an organiser of the album, a sys-admin
 * removing it for abuse (D208, through System, never seeing it), a sys-admin
 * forgetting the guest who added it (D259), the photographer taking back
 * their own set's item (#587, D208), or the nightly job at 13 months (by default). The audit row has ids and who did it, never the
 * photo, its name or a person's name.
 */
export class MemoryRefused extends Error {
  constructor(public statusCode: number, message: string) {
    super(message)
  }
}

export async function destroyMemory(
  item: { id: string, groupId: string, memberId: string, shelf: string, supplierOrganizationId?: string | null, kind: string, size: number, objectKey: string, smallKey: string | null },
  by: DestroyBy,
  storage: Pick<StorageProvider, 'delete'>
): Promise<{ ok: true }> {
  if (!mayDestroy(item, by)) throw new MemoryRefused(403, item.shelf === 'partner' ? 'Only the photographer can take back their own photos. You can choose Not in our story instead.' : 'Only the person who added it, or an organiser, can remove it. You can choose Not in our story instead.')
  await storage.delete(item.objectKey)
  if (item.smallKey) await storage.delete(item.smallKey)
  await getAdminDB().delete(memoryItem).where(eq(memoryItem.id, item.id))
  await logAuditEvent({
    userId: 'sysAdmin' in by ? by.sysAdmin : 'forgotten' in by ? by.forgotten : 'partner' in by ? by.user : undefined,
    category: 'memories',
    action: 'job' in by ? 'memory_expired' : 'sysAdmin' in by ? 'memory_removed_for_abuse' : 'forgotten' in by ? 'memory_removed_guest_forgotten' : 'partner' in by ? 'memory_taken_back_by_photographer' : 'memory_removed',
    targetType: 'memory_item',
    targetId: item.id,
    status: 'success',
    details: JSON.stringify({ group: item.groupId, by: 'member' in by ? { member: by.member, role: by.role } : 'job' in by ? 'retention' : 'forgotten' in by ? 'guest forgotten' : 'partner' in by ? { partner: by.partner } : 'sys-admin', kind: item.kind, size: item.size })
  })
  return { ok: true }
}
