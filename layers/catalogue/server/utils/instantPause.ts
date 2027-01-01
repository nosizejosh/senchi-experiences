import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { partnership, product } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { clearPublicCaches } from './publicCache'

/**
 * A partner's instant booking, paused (#1089, D450): its stops are sold on
 * request until the pause is lifted, whatever a product or an occasion says.
 *
 * It is a mark on the agreement, not a change to each product: an occasion's
 * bundle names its own way of booking, which wins over the product's, so
 * changing products alone would go on selling the same stops at once. And
 * lifting it puts back exactly what was there, changes made meanwhile included.
 *
 * Every reader of how a stop is booked reads it here: `bookingModeNow` in a
 * query, `modeNow()` (shared) where an occasion's own way wins. `instant-pause.test.ts`
 * fails one that reads `product.bookingMode` for a guest by itself.
 */
export const instantPaused = sql<boolean>`exists (select 1 from ${partnership} ip where ip.id = ${product.partnershipId} and ip.instant_paused_at is not null)`
/** How a product is booked today */
export const bookingModeNow = sql<string>`case when ${product.bookingMode} = 'instant' and ${instantPaused} then 'on_request' else ${product.bookingMode} end`

/** What of the partner's a guest gets at once today, by itself, in an occasion or from a flat's menu (`inStay`): what a pause would change */
export async function instantProducts(partnerId: string): Promise<Array<{ id: string, name: string, inStay: 'no' | 'also' | 'only' }>> {
  const { rows } = await getAdminDB().execute(sql`
    select p.id, p.name, case when p.booking_mode = 'instant' then p.in_stay else 'no' end as "inStay" from product p join partnership s on s.id = p.partnership_id
    where s.partner_organization_id = ${partnerId}::uuid and s.instant_paused_at is null and p.status = 'published'
      and (p.booking_mode = 'instant' or exists (select 1 from theme t cross join jsonb_array_elements(coalesce(t.default_bundle, '[]'::jsonb)) i where t.status = 'bookable' and i->>'product' = p.slug and i->>'booking' = 'instant') and p.in_stay <> 'only')
    order by p.name, p.id`)
  return rows as Array<{ id: string, name: string, inStay: 'no' | 'also' | 'only' }>
}

/** Paused with every host it supplies: one that took it on since the pause sells its stops at once, so that isn't paused */
export async function instantIsPaused(partnerId: string): Promise<boolean> {
  const deals = await getAdminDB().select({ at: partnership.instantPausedAt }).from(partnership).where(eq(partnership.partnerOrganizationId, partnerId))
  return deals.length > 0 && deals.every(d => d.at)
}

/** Pauses it with every host the partner supplies. Again does nothing. Bookings already made keep the way they were made */
export async function pauseInstant(partnerId: string): Promise<number> {
  const done = await getAdminDB().update(partnership).set({ instantPausedAt: new Date() }).where(and(eq(partnership.partnerOrganizationId, partnerId), isNull(partnership.instantPausedAt))).returning({ id: partnership.id })
  // Also when nothing was left to do: the run before may have stopped here
  await clearPublicCaches()
  return done.length
}

export async function resumeInstant(partnerId: string): Promise<number> {
  const done = await getAdminDB().update(partnership).set({ instantPausedAt: null }).where(and(eq(partnership.partnerOrganizationId, partnerId), isNotNull(partnership.instantPausedAt))).returning({ id: partnership.id })
  await clearPublicCaches()
  return done.length
}
