import { z } from '../../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requireMoneyAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { undoTakeBack } from '../../../../../utils/scoutPayChange'

/** POST /api/admin/scout-pay/lines/:id/undo — undoes a fee taken back by mistake (#1332, D537), by the id of the line that took it: a sys-admin with two-step sign-in, a reason and `confirm`, and only while no payout with it was sent or paid. The fee stands again at its own amount; no amount is sent */
const body = z.object({ reason: z.string().trim().min(3).max(300), confirm: z.literal(true) }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Say why in a few words, and confirm it.' })
  return await undoTakeBack(me.id, routeId(event), input.data.reason)
})
