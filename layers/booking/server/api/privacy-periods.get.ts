import { rulesNow } from '~~/server/utils/ruleSettings'
import { privacyPeriods, RETENTION_RULES } from '../../shared/utils/retentionRules'
import { privacyVersionNow } from '../utils/privacyVersionNow'

/**
 * GET /api/privacy-periods — public by design (#664, D282): how long guests'
 * and approached businesses' data is kept, from System → Guests and data, and the version of the
 * privacy notice they make, so the notice says what the clear-out jobs do.
 * No other setting, no personal data; a minute's cache.
 */
export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'public, max-age=60')
  const rules = await rulesNow(RETENTION_RULES)
  return { ...privacyPeriods(rules), version: await privacyVersionNow() }
})
