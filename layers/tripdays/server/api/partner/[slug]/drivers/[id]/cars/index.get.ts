import { requirePickupAccess } from '../../../../../../utils/pickupAccess'
import { carChoices } from '../../../../../../utils/rideCars'
import { idParam } from '../../../../../../utils/tripDayInput'

/**
 * GET /api/partner/:slug/drivers/:id/cars?no= — the cars and drivers that can
 * go for one booked ride, and why the others can't (#1123, D533). Whoever runs
 * it, or its host when that one has no login; its owners and admins, who
 * are the ones that choose; members read what was chosen on Drivers. Another business's ride is 404.
 */
export default defineEventHandler(async (event) => {
  const access = await requirePickupAccess(event, { write: true })
  setHeader(event, 'cache-control', 'private, no-store')
  const no = Number(getQuery(event).no ?? 1)
  if (!Number.isInteger(no) || no < 1 || no > 50) throw createError({ statusCode: 400, statusMessage: 'Which of its cars?' })
  return carChoices(idParam(event), no, access.org.id)
})
