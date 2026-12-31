import { requireSysAdmin } from '../../../../payments/server/utils/requireSysAdmin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { ruleLimits } from '../../../../rules/server/utils/rulebook'
import { PLACE_RULES } from '../../../shared/utils/placeRules'
import { placeUseNow } from '../../utils/placeCache'
import { placesCompany } from '../../utils/placeService'

/**
 * GET /api/admin/places — sys-admins only (#1270, D467): who is chosen, whether
 * its key is there (never the key), and this month's look-ups against R39.
 */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const [{ provider }, company, limits, use] = await Promise.all([rulesNow(PLACE_RULES), placesCompany(), ruleLimits('R39'), placeUseNow()])
  return { provider, ready: !!company, ours: company?.ours ?? false, used: use.reduce((n, u) => n + u.count, 0), most: Number(limits.lookups) }
})
