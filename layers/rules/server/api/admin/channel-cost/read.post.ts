import { usePgBoss } from '~~/server/plugins/pgboss'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { CHANNEL_COST_QUEUE, metaConnected } from '../../../utils/channelCost'

/** POST /api/admin/channel-cost/read — sys-admins only (#1097, D502). Reads Meta's spend now, as the morning's job does (202). 409 while Meta isn't connected */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  if (!await metaConnected()) throw createError({ statusCode: 409, statusMessage: 'Meta isn\'t connected, or Channel cost is switched off.' })
  const job = await (await usePgBoss()).send(CHANNEL_COST_QUEUE, {})
  setResponseStatus(event, 202)
  return { job }
})
