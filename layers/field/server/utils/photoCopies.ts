import { inArray, sql } from 'drizzle-orm'
import { fromDrizzle } from 'pg-boss'
import { fieldPhoto, tip } from '~~/server/database/schema'
import { usePgBoss } from '~~/server/plugins/pgboss'
import { getAdminDB } from '~~/server/utils/db-admin'
import { destroyFieldPhoto } from '../../../files/server/utils/fieldPhoto'

/**
 * Deleting a scout's photo from the store (#1139). Asked for in the same
 * transaction that takes its row away, and done by a job, so a slow store
 * holds no lock up, and one that refuses is asked again for about two days: a
 * copy is never left with nothing pointing at it. One whose row is there is
 * never touched.
 */
export const PHOTO_COPIES_QUEUE = 'field.photo-copies'
interface Copies { organizationId: string, prospectId: string, ids: string[] }

export async function queueCopies(copies: Copies, tx: Parameters<typeof fromDrizzle>[0], after = 0) {
  if (!copies.ids.length) return
  await (await usePgBoss()).send(PHOTO_COPIES_QUEUE, copies, { db: fromDrizzle(tx, sql), startAfter: after, retryLimit: 14, retryDelay: 10, retryBackoff: true })
}

export async function dropCopies({ ids, ...at }: Copies) {
  // A scout's photo has a row of its own; a tip's (#1110) is on the tip
  const kept = new Set<string | null>([...await getAdminDB().select({ id: fieldPhoto.id }).from(fieldPhoto).where(inArray(fieldPhoto.id, ids)), ...await getAdminDB().select({ id: tip.photoId }).from(tip).where(inArray(tip.photoId, ids))].map(x => x.id))
  const gone = await Promise.all(ids.filter(id => !kept.has(id)).map(id => destroyFieldPhoto({ ...at, id })))
  if (gone.includes(false)) throw new Error('a photo\'s copy is still in the store')
}
