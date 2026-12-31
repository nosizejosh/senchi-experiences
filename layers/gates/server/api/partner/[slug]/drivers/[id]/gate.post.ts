import { UUID } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requirePickupAccess } from '../../../../../../../tripdays/server/utils/pickupAccess'
import { dayStop } from '../../../../../../../tripdays/server/utils/dayStops'
import { entersDriver } from '../../../../../../../tripdays/server/utils/tripDrivers'
import { giveGuestGate } from '../../../../../utils/guestGate'

/**
 * POST /api/partner/:slug/drivers/:id/gate — the link to a guest's own gate,
 * for the driver (#1307, D484): the owners and admins of whoever says who
 * drives that pick-up, from its day on, and never after. Each time is written
 * down. Another business's pick-up is a 404.
 */
export default defineEventHandler(async (event) => {
  const access = await requirePickupAccess(event, { write: true })
  setHeader(event, 'cache-control', 'private, no-store')
  const id = getRouterParam(event, 'id') ?? ''
  const s = UUID.test(id) ? await dayStop(id) : null
  // A sys-admin who isn't theirs passes the guard's read, not this
  if (!s || !entersDriver(s, access.org.id)) throw createError({ statusCode: 404, statusMessage: 'Pick-up not found' })
  return await giveGuestGate(id, access.user.id)
})
