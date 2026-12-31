import { z } from '../../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId, UUID } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { payAs } from '../../../../utils/tips'

/** PUT /api/admin/tips/spotters/:id — paid in cash as this affiliate, or in trip credit (null). Refused while Rewards in cash is off. Sys-admins with two-step sign-in */
const body = z.object({ payeeId: z.string().regex(UUID).nullable() }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Choose who is paid.' })
  return await payAs(me.id, routeId(event), input.data.payeeId)
})
