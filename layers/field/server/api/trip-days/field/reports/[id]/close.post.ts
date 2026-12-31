import { z } from '../../../../../../../shared/app/utils/zod'
import { requireDuty } from '../../../../../../../tripdays/server/utils/dutyRoster'
import { idParam } from '../../../../../../../tripdays/server/utils/tripDayInput'
import { closeReport } from '../../../../../utils/fieldReports'

/** POST /api/trip-days/field/reports/:id/close — sorted (#1108): { note }, what was done. 422 for a safety report without one */
const body = z.object({ note: z.string().max(4000) })
export default defineEventHandler(async (event) => {
  const me = await requireDuty(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Say what was done.' })
  await closeReport(idParam(event), b.data.note, me)
  return { ok: true }
})
