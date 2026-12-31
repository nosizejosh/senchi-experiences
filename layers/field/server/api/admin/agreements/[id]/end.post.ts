import { z } from '../../../../../../shared/app/utils/zod'
import { requireTwoStep } from '../../../../../../booking/server/utils/twoStep'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { endOne } from '../../../../utils/agreementOffice'

/** POST /api/admin/agreements/:id/end — ends one we haven't signed, with why (#1105, D506). One both have signed is refused. Sys-admins with two-step sign-in */
const body = z.object({ note: z.string().trim().min(3).max(300), confirm: z.literal(true) }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  await requireTwoStep(me.id, 'end an agreement')
  setHeader(event, 'cache-control', 'private, no-store')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Say why in a few words, and confirm.' })
  return await endOne(me.id, routeId(event), input.data.note)
})
