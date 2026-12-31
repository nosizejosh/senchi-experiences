import { z } from '../../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { endCampaign } from '../../../../../utils/channelCost'

const body = z.object({ endedOn: z.string().max(10) }).strict()

/** POST /api/admin/channel-cost/campaigns/:id/end — sys-admins only (#1097, D501). The last day a campaign ran. It stops nothing at Meta */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 404, statusMessage: 'No such campaign' })
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Send the last day it ran.' })
  return endCampaign(id, b.data.endedOn, me.id)
})
