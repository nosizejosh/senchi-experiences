import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { AI_DESKS, STAFF_DESK_IDS } from '../../../../../concierge/shared/utils/aiDesks'
import { OPS_RULES } from '../../../../shared/utils/opsRules'
import { listOpsDrafts } from '../../../utils/opsDrafts'
import { listOpsTokens } from '../../../utils/opsTokens'

/** GET /api/admin/ops — sys-admins only (#1092): whether it is on, each token without what opens it, and the drafts desks left */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'no-store')
  const [rules, tokens, drafts] = await Promise.all([rulesNow(OPS_RULES), listOpsTokens(), listOpsDrafts()])
  return { on: rules.switch === 'on', tokenDays: rules.tokenDays, desks: STAFF_DESK_IDS.map(id => ({ id, name: AI_DESKS[id].name })), tokens, ...drafts }
})
