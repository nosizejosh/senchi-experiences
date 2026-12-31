import { sendFieldPhoto } from '../../../../../../../files/server/utils/fieldPhoto'
import { requireDuty } from '../../../../../../../tripdays/server/utils/dutyRoster'
import { idParam } from '../../../../../../../tripdays/server/utils/tripDayInput'
import { readableReport } from '../../../../../utils/fieldReports'

/** GET /api/trip-days/field/reports/:id/photo — a report's photo (#1108), for whoever may read the report */
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  const r = await readableReport(idParam(event), me)
  if (!r.photoId) throw createError({ statusCode: 404, statusMessage: 'Photo not found' })
  return await sendFieldPhoto(event, { organizationId: r.organizationId, prospectId: r.id, id: r.photoId })
})
