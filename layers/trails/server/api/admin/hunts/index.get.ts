import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { HUNT_RULES } from '../../../../shared/utils/huntRules'
import { huntList, huntTrails } from '../../../utils/huntData'

/** GET /api/admin/hunts — sys-admins (#934): the hunts, the trails one can be made from, and today's rules. No words, no numbers */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'no-store')
  const [hunts, trails, rules] = await Promise.all([huntList(), huntTrails(), rulesNow(HUNT_RULES)])
  return { hunts, trails, rules }
})
