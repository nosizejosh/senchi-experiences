import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { agentCallDays } from '../../../utils/agentCalls'

/** GET /api/admin/activity/agents — AI agents' calls a day for two weeks, as numbers (#1036, D426). Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { days: await agentCallDays() }
})
