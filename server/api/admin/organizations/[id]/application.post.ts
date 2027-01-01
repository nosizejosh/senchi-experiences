import { z } from 'zod'
import { requireMoneyAdmin } from '../../../../../layers/payments/server/utils/requireSysAdmin'
import { decideApplication } from '../../../../utils/orgApplications'

const note = z.string().trim().min(10).max(1000)
/** When the one they read was sent, so a decision never lands on another */
const readAt = z.iso.datetime().nullable()
const body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('approve'), readAt, checks: z.object({ identity: z.literal(true), licence: z.literal(true), agreement: z.literal(true) }), hostId: z.uuid().optional(), partnerType: z.enum(['cook', 'driver', 'other']).optional(), cars: z.array(z.strictObject({ id: z.uuid(), seenAt: z.iso.datetime() })).max(1000).optional(), note: z.string().trim().max(1000).optional() }),
  z.object({ action: z.literal('changes'), readAt, note }),
  z.object({ action: z.literal('decline'), readAt, note })
])

/**
 * POST /api/admin/organizations/:id/application — 82Brands decides a sent
 * application (#68, D291): approve, with every check ticked, which makes the
 * organisation a host, or a guide, cook or maker a partner of `hostId` (#138), or a car owner 82Brands' own partner with the `cars` that were read (#1120); send it back for a change; or decline it, both with a
 * note the business reads. One declined can be sent back too, which opens it again. A sys-admin with two-step sign-in, because a host
 * sells to guests and is paid. Audited, and the business is emailed.
 */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!z.uuid().safeParse(id).success) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Tick every check to approve it, or say why in at least 10 characters to send it back or decline it' })
  return await decideApplication(id, parsed.data, parsed.data.readAt, user.id)
})
