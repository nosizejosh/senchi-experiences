import { requireSysAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { z } from '../../../../../../../shared/app/utils/zod'
import { idParam } from '../../../../../../../tripdays/server/utils/tripDayInput'
import { openReportIssue } from '../../../../../utils/fieldReports'

/** POST /api/trip-days/field/reports/:id/issue — a GitHub issue from a problem with our site (#1108, D64): { title, words }, as a sys-admin read them. Never the scout, the place or the photo. Sys-admins only, as the Test Lab's */
const body = z.object({ title: z.string().max(400), words: z.string().max(4000) })
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Give it a title and say what was seen.' })
  return await openReportIssue(idParam(event), b.data, me)
})
