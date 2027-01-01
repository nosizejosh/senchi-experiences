import { and, inArray, sql } from 'drizzle-orm'
import { tripDriver } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'

/**
 * Reading who drives a pick-up (#1112). On its own, so the booking layer can
 * read it (#1289) without loading what writes and sends.
 */
export type TripDriver = typeof tripDriver.$inferSelect

/**
 * Whether the guest's message about these details is known not to have got
 * there: WhatsApp said so minutes later, and neither a text nor an email stood
 * in. Then nobody has told them, whatever was marked when it was sent
 */
const LOST = sql<boolean>`(not ${tripDriver.toldByHand} and exists (
  select 1 from message_log m where m.kind = 'driver_details' and m.channel = 'whatsapp' and m.status = 'failed' and coalesce(m.cover, '') not in ('sending', 'sent', 'unclear', 'held')
    and m.subject = ${tripDriver.bookingLineId}::text || ':' || ${tripDriver.version}::text || ':' || ${tripDriver.toldFor}::text
    and not exists (select 1 from message_log o where o.kind = m.kind and o.subject = m.subject and o.channel <> 'whatsapp' and o.status in ('sending', 'sent', 'delivered', 'read', 'unclear', 'held'))))`
/** The trip has moved since its car was chosen from the owner's list (#1123): that car may be out on the new day, so nobody is driving until it is chosen again */
const MOVED = sql`exists (select 1 from ride_car r join booking_line l on l.id = r.booking_line_id where r.booking_line_id = ${tripDriver.bookingLineId} and r.ended_at is null and r.for_date <> l.on_date)`
export async function driversOf(lineIds: string[]): Promise<TripDriver[]> {
  if (!lineIds.length) return []
  const rows = await getAdminDB().select({ d: tripDriver, lost: LOST }).from(tripDriver).where(and(inArray(tripDriver.bookingLineId, lineIds), sql`not ${MOVED}`))
  return rows.map(({ d, lost }) => lost ? { ...d, toldVersion: null, toldFor: null } : d)
}
export const driverOf = async (lineId: string): Promise<TripDriver | null> => (await driversOf([lineId]))[0] ?? null
