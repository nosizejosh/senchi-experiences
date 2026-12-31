import { z } from '../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { VERIFY_LIMITS, type CallPoint } from '../../../../../shared/utils/verify'
import { recordCall } from '../../../../utils/verify'

/** POST /api/admin/verify/:id/call — what came of ringing them: nobody answered, or each point confirmed or not. A no sends the pack back to its scout with the note */
const points = z.object({ rates: z.boolean(), days: z.boolean(), agreed: z.boolean() } satisfies Record<CallPoint, unknown>).strict()
const body = z.discriminatedUnion('answered', [
  z.object({ answered: z.literal(false) }).strict(),
  z.object({ answered: z.literal(true), points, note: z.string().max(VERIFY_LIMITS.note).nullish() }).strict()
])
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'One of those answers can\'t be read. Reload the page and try again.' })
  return await recordCall(me.id, routeId(event), input.data)
})
