import { requirePartnerAccess } from '../../../../../../booking/server/utils/partnerPortal'
import { driverBody, idParam } from '../../../../utils/tripDayInput'
import { saveDriver } from '../../../../utils/tripDrivers'

/** PUT /api/partner/:slug/drivers/:id — who drives one of the partner's own pick-ups (#1112): { name, phone, car }. Its owners and admins; another's 404. The guest is sent it by the site */
export default defineEventHandler(async (event) => {
  const access = await requirePartnerAccess(event, { answer: true })
  return saveDriver(idParam(event), await driverBody(event), { userId: access.user.id, partnerId: access.org.id })
})
