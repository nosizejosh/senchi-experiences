import { z } from '../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { LEAD_NOS, type LeadNo } from '../../../../../shared/utils/atlasDiscovery'
import { declineLead } from '../../../../utils/atlasDiscovery'

const body = z.object({ no: z.enum(Object.keys(LEAD_NOS) as [LeadNo, ...LeadNo[]]) }).strict()

/** POST /api/admin/atlas-leads/:id/decline { no } — no, and why: it isn't proposed again (#1111). Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = z.uuid().safeParse(getRouterParam(event, 'id'))
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!id.success) throw createError({ statusCode: 404, statusMessage: 'No such lead' })
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Say why not.' })
  return await declineLead(me.id, id.data, input.data.no)
})
