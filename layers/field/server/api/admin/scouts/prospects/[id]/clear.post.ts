import { z } from '../../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requireMoneyAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { clearProspect } from '../../../../../utils/prospectClear'

/** POST /api/admin/scouts/prospects/:id/clear — deletes a business a scout found, at its request (#1139): a sys-admin with two-step sign-in, naming it. Can't be undone; the event log keeps its id */
const body = z.object({ expectName: z.string().max(400) }).strict()
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Say which business to clear.' })
  setHeader(event, 'cache-control', 'private, no-store')
  return await clearProspect(user.id, routeId(event), input.data.expectName)
})
