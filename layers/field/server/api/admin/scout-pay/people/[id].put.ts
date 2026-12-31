import { z } from '../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { requireMoneyAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { setScoutAccount } from '../../../../utils/scoutPayChange'

/** PUT /api/admin/scout-pay/people/:id — where a scout is paid (#1107, D503): Paystack's recipient code, never a phone number. A sys-admin with two-step sign-in */
const body = z.object({ recipient: z.string().trim().regex(/^RCP_[a-z0-9]{6,40}$/i) }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'The payout recipient is Paystack\'s code (RCP_…), never a phone number.' })
  return await setScoutAccount(me.id, routeId(event), input.data.recipient)
})
