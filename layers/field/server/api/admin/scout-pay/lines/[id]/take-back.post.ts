import { z } from '../../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requireMoneyAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { takeBackFee } from '../../../../../utils/scoutPayChange'

/** POST /api/admin/scout-pay/lines/:id/take-back — takes back the fee for one partner (#1107, D503): a sys-admin with two-step sign-in, a reason, the amount they saw and `confirm`. It comes off the next payout; the amount taken back is the fee's own, never the request's */
const body = z.object({ why: z.enum(['false_details', 'never_agreed']), expectPesewas: z.number().int().positive(), note: z.string().trim().max(300).nullish(), confirm: z.literal(true) }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Say why the fee is taken back, and confirm the amount.' })
  return await takeBackFee(me.id, routeId(event), { why: input.data.why, expectPesewas: input.data.expectPesewas, note: input.data.note || null })
})
