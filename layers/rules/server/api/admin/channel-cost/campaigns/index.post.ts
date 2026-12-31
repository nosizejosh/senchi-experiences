import { z } from '../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { logCampaign } from '../../../../utils/channelCost'

const body = z.object({ channel: z.string().max(120), campaign: z.string().max(120), productId: z.string().uuid(), startedOn: z.string().max(10), adSetId: z.string().trim().max(25).nullable().default(null) }).strict()

/** POST /api/admin/channel-cost/campaigns — sys-admins only (#1097, D501). Logs a campaign for one product; 409 while the product has fewer ratings than rule R9 asks for */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Send the channel, the campaign, its product and the day it started.' })
  const made = await logCampaign({ ...b.data, adSetId: b.data.adSetId || null }, me.id)
  setResponseStatus(event, 201)
  return made
})
