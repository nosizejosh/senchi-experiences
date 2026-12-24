import { z } from 'zod'
import { requireMoneyAdmin } from '../../../../../layers/payments/server/utils/requireSysAdmin'
import { decideApplication } from '../../../../utils/orgApplications'

const note = z.string().trim().min(10).max(1000)
const body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('approve'), checks: z.object({ identity: z.literal(true), licence: z.literal(true), agreement: z.literal(true) }), note: z.string().trim().max(1000).optional() }),
  z.object({ action: z.literal('changes'), note }),
  z.object({ action: z.literal('decline'), note })
])

/**
 * POST /api/admin/organizations/:id/application — 82Brands decides a sent
 * application (#68, D291): approve, with every check ticked, which makes the
 * organisation a host; send it back for a change; or decline it, both with a
 * note the business reads. A sys-admin with two-step sign-in, because a host
 * sells to guests and is paid. Audited, and the business is emailed.
 */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!z.uuid().safeParse(id).success) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Tick every check to approve it, or say why in at least 10 characters to send it back or decline it' })
  return await decideApplication(id, parsed.data, user.id)
})
