import { z } from '../../../../../../shared/app/utils/zod'
import { checkIn } from '../../../../utils/checkIns'
import { fieldHome } from '../../../../utils/fieldReports'
import { requireScout } from '../../../../utils/scoutAccess'

/** POST /api/scout/:slug/check-ins — going out (#1108, D496): { id, going, phone, where, at, backBy }. `id` is the phone's, so one sent twice is one; one still open is ended by it. Answers with what the phone keeps. 409 `off` */
const body = z.object({ id: z.uuid(), going: z.string().max(1000), phone: z.string().max(40), where: z.object({ lat: z.number(), lng: z.number() }).nullable(), at: z.string().max(40), backBy: z.string().max(40) })
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event, 'create')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Something is missing. Check in again.' })
  const me = { orgId: org.id, userId: user.id }
  await checkIn(me, input.data)
  return await fieldHome(me)
})
