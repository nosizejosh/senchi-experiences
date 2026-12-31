import { z } from '../../../../../../shared/app/utils/zod'
import { requireTwoStep } from '../../../../../../booking/server/utils/twoStep'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { countersign } from '../../../../utils/agreementOffice'

/** POST /api/admin/agreements/:id/countersign — signs for us, after the partner (#1105, D506): a sys-admin with two-step sign-in, never whoever brought them, who types their name and names the words they read by their fingerprint. Then both get their copy */
const body = z.object({ name: z.string().max(200), partnershipId: z.uuid(), expectHash: z.string().regex(/^[0-9a-f]{64}$/), otherName: z.boolean().optional(), confirm: z.literal(true) }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  await requireTwoStep(me.id, 'sign an agreement')
  setHeader(event, 'cache-control', 'private, no-store')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Type your name, choose whose agreement it is, and confirm you have read it.' })
  return await countersign({ id: me.id, email: me.email }, routeId(event), input.data)
})
