import { z } from '../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { askAsPerson } from '../../../approvals/approvals'

const body = z.object({ kind: z.string().max(60), input: z.unknown(), why: z.string().max(400) })

/** POST /api/admin/approvals — asks for something somebody else must approve: a refund on a payment (#1090, D451). It moves nothing, so two-step sign-in is the approver's. Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Send what to approve and why.' })
  setResponseStatus(event, 201)
  return askAsPerson(b.data.kind, b.data.input, b.data.why, me.id)
})
