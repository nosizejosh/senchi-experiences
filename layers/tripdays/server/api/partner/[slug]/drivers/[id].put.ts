import { requirePickupAccess } from '../../../../utils/pickupAccess'
import { driverBody, idParam } from '../../../../utils/tripDayInput'
import { saveDriver } from '../../../../utils/tripDrivers'

/** PUT /api/partner/:slug/drivers/:id — who drives one of the business's pick-ups (#1112): { name, phone, car }. Its owners and admins; another's 404. The guest is sent it by the site */
export default defineEventHandler(async (event) => {
  const access = await requirePickupAccess(event, { write: true })
  return saveDriver(idParam(event), await driverBody(event), { userId: access.user.id, orgId: access.org.id })
})
