import { logAuditEvent } from '~~/server/utils/auditLogger'
import { requireHostAccess, routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { hostStay, removeChannel } from '../../../../../../utils/hostChannels'
import { BookingError } from '../../../../../../utils/submitBooking'

/** DELETE /api/host/:slug/products/:id/channels/:feedId — disconnects a channel: its nights stop counting here and our link stops working (#65, D323). Owners and admins */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const stay = await hostStay(org.id, routeId(event))
  if (!stay) throw createError({ statusCode: 404, statusMessage: 'Product not found' })
  try {
    const gone = await removeChannel(org.id, stay.id, routeId(event, 'feedId'))
    await logAuditEvent({ userId: user.id, category: 'catalogue', action: 'channel.removed', targetType: 'product', targetId: stay.id, status: 'success', details: JSON.stringify({ host: org.slug, stay: stay.slug, channel: gone.channel }) })
    await clearPublicCaches()
    return { ok: true }
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
