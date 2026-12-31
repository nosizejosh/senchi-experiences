import { z } from '../../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { checkOut } from '../../../../../utils/checkIns'
import { fieldHome } from '../../../../../utils/fieldReports'
import { requireScout } from '../../../../../utils/scoutAccess'

/** POST /api/scout/:slug/check-ins/:id/out — back (#1108, D496): { at }. Nobody is called any more. Taken whether the switch is on or off */
const body = z.object({ at: z.string().max(40).optional() })
export default defineEventHandler(async (event) => {
  const { user, org } = await requireScout(event, 'update')
  const input = body.safeParse(await readBody(event).catch(() => null) ?? {})
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Something is missing. Check out again.' })
  const me = { orgId: org.id, userId: user.id }
  await checkOut(me, routeId(event), input.data.at)
  return await fieldHome(me)
})
