import { z } from '../../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { nameAdSet } from '../../../../../utils/channelCost'

const body = z.object({ adSetId: z.string().trim().max(25) }).strict()

/** PATCH /api/admin/channel-cost/campaigns/:id — sys-admins only (#1097, D502). Names a campaign's ad set at Meta, one of our own account's */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 404, statusMessage: 'No such campaign' })
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Send the ad set\'s number.' })
  return nameAdSet(id, b.data.adSetId, me.id)
})
