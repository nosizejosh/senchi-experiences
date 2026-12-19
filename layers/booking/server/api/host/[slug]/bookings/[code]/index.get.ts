import { requireHostAccess } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { geoSite } from '../../../../../../../catalogue/server/utils/geoRecords'
import { isBookingCode } from '../../../../../../shared/utils/holds'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { staffBooking } from '../../../../../utils/staffBookings'

/**
 * GET /api/host/:slug/bookings/:code — one booking for staff (#45, D104):
 * the guest's contact, stops with their partner and answer, payments with
 * their refunds, money, and the history. Owners and admins (and a
 * sys-admin) also get the guest's own link and a WhatsApp message with it,
 * to send a quote or the booking. Another host's booking is 404.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  if (!isBookingCode(code)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const found = await staffBooking(access.org.id, code, { canEdit: access.canEdit, origin: geoSite(event).origin })
  if (!found) throw createError({ statusCode: 404, statusMessage: 'Booking not found' })
  setHeader(event, 'cache-control', 'private, no-store')
  // Only a sys-admin records or reverses a bank transfer on credit (#583, D254)
  return { ...found, canRecordTransfers: isSystemAdmin(access.user.role) }
})
