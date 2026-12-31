import { z } from '../../../../../../shared/app/utils/zod'
import { requireTwoStep } from '../../../../../../booking/server/utils/twoStep'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { normalisePhone } from '../../../../../../themes/shared/utils/contact'
import { setScoutPhone } from '../../../../utils/agreementOffice'

/** PUT /api/admin/agreements/scouts/:id — a scout's own number, so no partner's code goes to it (#1105, D505); null takes it off. Sys-admins with two-step sign-in */
const body = z.object({ phone: z.string().max(40).nullable() }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  await requireTwoStep(me.id, 'change a scout\'s number')
  setHeader(event, 'cache-control', 'private, no-store')
  const input = body.safeParse(await readBody(event).catch(() => null))
  const phone = input.success && input.data.phone !== null ? normalisePhone(input.data.phone) : null
  if (!input.success || (input.data.phone !== null && !phone)) throw createError({ statusCode: 400, statusMessage: 'Check the number: 024 123 4567, or +233 24 123 4567.' })
  return await setScoutPhone(me.id, routeId(event), phone)
})
