import { requirePickupAccess } from '../../../../utils/pickupAccess'
import { partnerPickups } from '../../../../utils/tripDrivers'

/** GET /api/partner/:slug/drivers — the pick-ups a partner, or a host for its own and those of partners with no login, says the driver of, from today on (#1112, R27). Its members; booking codes only, never a guest */
export default defineEventHandler(async (event) => {
  const access = await requirePickupAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { canEdit: access.canEdit, ...await partnerPickups(access.org.id) }
})
