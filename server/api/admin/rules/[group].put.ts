import { z } from '../../../../layers/shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../layers/payments/server/utils/requireSysAdmin'
import { saveRules } from '../../../utils/ruleSettings'
import { ruleGroupOf } from '../../../utils/ruleGroups'
import { hostPayProblem } from '../../../../layers/booking/server/utils/hostStops'
import { deskSwitchProblem } from '../../../../layers/concierge/server/lib/deskProof'
import { moveAllShown } from '../../../../layers/booking/server/utils/ratings'
import { RATING_RULES } from '../../../../layers/booking/shared/utils/ratings'
import { syncFleetProducts } from '../../../../layers/catalogue/server/utils/fleetSale'
import { clearPublicCaches } from '../../../../layers/catalogue/server/utils/publicCache'

const body = z.object({ settings: z.record(z.string(), z.unknown()), reason: z.string().max(300), basedOn: z.string().max(40).nullable() })

/**
 * PUT /api/admin/rules/:group — saves one group of business rules (D267):
 * a sys-admin with two-step sign-in, every field inside its bounds (422),
 * a reason and the version read (409). Audited `rules.settings_changed`;
 * applies forward only.
 */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const g = ruleGroupOf(getRouterParam(event, 'group'))
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Send the settings, a reason and the version you read' })
  // Hosts are paid from the list only once payouts are on (#730); an AI desk is switched on only once its tests have passed (#1094)
  const refused = hostPayProblem(g, b.data.settings) ?? deskSwitchProblem(g.key, b.data.settings)
  if (refused) throw createError({ statusCode: 409, statusMessage: refused })
  const saved = await saveRules(g, b.data.settings, { userId: user.id, reason: b.data.reason, basedOn: b.data.basedOn })
  // Fewer ratings needed: products that have them show theirs now, not at the next one (#1202)
  if (g.key === RATING_RULES.key) await moveAllShown()
  // Which papers a car needs decides at once which cars can go (#1118)
  if (g.key === 'fleet') await syncFleetProducts({ userId: user.id, reason: 'papers rule changed' })
  // The public pages and the API read some rules (how far ahead closed dates are listed, #657): their copies go at once
  await clearPublicCaches()
  return saved
})
