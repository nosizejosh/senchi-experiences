import { rulesNow } from '~~/server/utils/ruleSettings'
import { GROUP_RULES } from '../../../shared/utils/groupRules'

/**
 * GET /api/groups — public: which way of joining a new shared plan starts
 * with, for the sheet that shares one (#1130, D428): { joinBy }, `link` or
 * `ask`, from System → Groups and split payment. Nothing about any plan.
 */
export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'no-store')
  return { joinBy: (await rulesNow(GROUP_RULES)).joinBy }
})
