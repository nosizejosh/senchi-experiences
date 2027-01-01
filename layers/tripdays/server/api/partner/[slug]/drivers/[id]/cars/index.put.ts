import { z } from '../../../../../../../../shared/app/utils/zod'
import { requirePickupAccess } from '../../../../../../utils/pickupAccess'
import { chooseCar } from '../../../../../../utils/rideCars'
import { idParam } from '../../../../../../utils/tripDayInput'

const body = z.strictObject({ no: z.number().int().min(1).max(50), vehicle: z.uuid(), name: z.string().max(200), phone: z.string().max(40), back: z.number().int().min(0).nullish() })

/**
 * PUT /api/partner/:slug/drivers/:id/cars — which car goes, and who drives it
 * (#1123): { no, vehicle, name, phone, back? }. Its owners and admins. A car or
 * a driver out then is refused (409), and so is one that can't go. A smaller
 * car is a question to the guest (D534): `back` is what the page said they get
 * back, checked against what the server works out and never used as an amount.
 */
export default defineEventHandler(async (event) => {
  const access = await requirePickupAccess(event, { write: true })
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Choose a car, and give the driver\'s name and phone number.' })
  return chooseCar(idParam(event), b.data, { userId: access.user.id, orgId: access.org.id })
})
