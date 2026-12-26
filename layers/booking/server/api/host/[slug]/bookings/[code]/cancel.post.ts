import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { booking, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { requireHostAccess } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { isBookingCode } from '../../../../../../shared/utils/holds'
import { cancelBooking } from '../../../../../utils/cancelBooking'
import { BookingError } from '../../../../../utils/submitBooking'

const body = z.object({
  /** guest: they asked, their terms apply; full_refund: a partner or the weather stopped the day */
  why: z.enum(['guest', 'full_refund']),
  /** The refund the preview showed; when today's sums differ, nothing changes (409) */
  expectRefundPesewas: z.number().int().min(0),
  /** On credit, the charge the preview showed the app will invoice (#632, D287); a different one is 409 */
  expectChargePesewas: z.number().int().min(0).optional(),
  /** Why the terms are set aside: required for a full refund (PRD: overrides need a reason and are logged; D104) */
  reason: z.string().trim().max(200).optional()
}).refine(b => b.why !== 'full_refund' || (b.reason ?? '').length >= 3, { path: ['reason'] })

/**
 * POST /api/host/:slug/bookings/:code/cancel — the host's owners and
 * admins, or a sys-admin, each with two-step sign-in (D61) (#323, D84). Cancels
 * the booking, gives its places back and refunds what the preview showed,
 * per payment. A full refund sets the terms aside, so it needs a reason,
 * audited as booking.refund_override (#45, D104). The booking must belong to the host in the address (404
 * otherwise); 409 when it has already ended or the refund changed.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!isBookingCode(code)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues.some(i => i.path[0] === 'reason') ? 'Say why everything goes back (a full refund sets the terms aside).' : 'Say why (guest or full_refund) and the refund you were shown.' })
  // Another host's booking is 404 before anything else is said about it
  const [b] = await getAdminDB().select({ id: booking.id }).from(booking).where(and(eq(booking.code, code), eq(booking.organizationId, access.org.id))).limit(1)
  if (!b) throw createError({ statusCode: 404, statusMessage: 'Booking not found' })
  // It refunds: everyone who cancels needs two-step sign-in, as on every money route (D61, D84)
  const [row] = await getAdminDB().select({ on: userTable.twoFactorEnabled }).from(userTable).where(eq(userTable.id, access.user.id)).limit(1)
  if (!row?.on) throw createError({ statusCode: 403, statusMessage: 'Two-step sign-in required', message: 'Turn on two-step sign-in in Settings → Security before a cancellation refunds a guest' })
  try {
    const r = await cancelBooking(code, { why: parsed.data.why, expectRefundPesewas: parsed.data.expectRefundPesewas, expectChargePesewas: parsed.data.expectChargePesewas, userId: access.user.id, organizationId: access.org.id })
    if (parsed.data.why === 'full_refund') {
      await logAuditEvent({ userId: access.user.id, category: 'booking', action: 'booking.refund_override', targetType: 'booking', targetId: code, details: JSON.stringify({ refundPesewas: r.refundPesewas, reason: parsed.data.reason }) })
    }
    return { ...r, perPayment: r.perPayment.map(({ reference, amountPesewas, roundedUpPesewas, tooSmall }) => ({ reference, amountPesewas, roundedUpPesewas, tooSmall })) }
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message, data: err.data })
    throw err
  }
})
