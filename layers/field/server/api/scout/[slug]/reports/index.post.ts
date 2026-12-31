import { z } from '../../../../../../shared/app/utils/zod'
import { REPORT_KIND_LIST, URGENCY_LIST } from '../../../../../shared/utils/fieldReports'
import { fieldHome, sendReport } from '../../../../utils/fieldReports'
import { requireScout } from '../../../../utils/scoutAccess'

/** POST /api/scout/:slug/reports — a problem from the field (#1108, D495): { id, kind, urgency, note, photo, at, where }. `id` is the phone's, so one sent twice is one; `photo` says a picture follows by itself. Answers with what the phone keeps. 409 `off`, 429 `day` (never for safety) */
const body = z.object({ id: z.uuid(), kind: z.enum(REPORT_KIND_LIST), urgency: z.enum(URGENCY_LIST), note: z.string().max(4000).nullable(), photo: z.boolean(), at: z.string().max(40), where: z.object({ lat: z.number(), lng: z.number() }).nullable() })
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event, 'create')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Something is missing. Report it again.' })
  const me = { orgId: org.id, userId: user.id }
  await sendReport(me, input.data)
  return await fieldHome(me)
})
