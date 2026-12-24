import { CONCIERGE_PROVIDERS } from '../../../shared/utils/concierge'
import { conciergeOn } from '../../utils/conciergeService'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { RETENTION_RULES } from '../../../../booking/shared/utils/retentionRules'
import { conciergeEnv } from '../../utils/conciergeEnv'

/**
 * GET /api/concierge/status — public by design (#61, D248, D250): whether the
 * planner's talk bar may send words to the concierge, and who runs the model
 * and what it keeps (named in the first-use line and the privacy notice, D239), and how many
 * days we keep a conversation (#664). Never why it is
 * off, the cap, the spend or the model's name. Asked once a planner page.
 */
export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'no-store')
  const { on } = await conciergeOn().catch(() => ({ on: false }))
  const p = CONCIERGE_PROVIDERS[conciergeEnv().provider]
  return { on, keepDays: (await rulesNow(RETENTION_RULES)).conciergeDays, provider: { name: p.name, country: p.country, keeps: p.keeps } }
})
