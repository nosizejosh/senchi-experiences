import { and, eq, isNull, sql } from 'drizzle-orm'
import { bookingLine, partnership } from '~~/server/database/schema'
import type { getAdminDB } from '~~/server/utils/db-admin'
import { partnerDeadline } from '../../shared/utils/partner'
import { partnerWindow, type PartnerAnswerRules } from '../../shared/utils/partnerAnswerRules'

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]

/**
 * Starts the clock on a booking's asks, when the money is in (settleCharge.ts)
 * or it goes on credit (credit.ts): each asked stop is due by the host's
 * window, with the partner's own hours in place of the host's when its
 * agreement has them (#677, D280). Stored on the line, so an ask keeps the
 * time it was given; a line that already has one is left alone.
 */
export async function startPartnerClocks(tx: Tx, b: { id: string, organizationId: string }, at: Date, hostWindow: PartnerAnswerRules) {
  const lines = await tx.select({ id: bookingLine.id, ownHours: partnership.answerHours }).from(bookingLine)
    .leftJoin(partnership, and(eq(partnership.hostOrganizationId, b.organizationId), eq(partnership.partnerOrganizationId, bookingLine.supplierOrganizationId)))
    .where(and(eq(bookingLine.bookingId, b.id), sql`${bookingLine.status} = 'requested'`, isNull(bookingLine.partnerDueAt)))
  for (const l of lines) {
    await tx.update(bookingLine).set({ partnerDueAt: partnerDeadline(at, partnerWindow(hostWindow, l.ownHours)) }).where(eq(bookingLine.id, l.id))
  }
}
