import { z } from '../../../../layers/shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../layers/payments/server/utils/requireSysAdmin'
import { saveRules } from '../../../utils/ruleSettings'
import { ruleGroupOf } from '../../../utils/ruleGroups'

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
  return await saveRules(g, b.data.settings, { userId: user.id, reason: b.data.reason, basedOn: b.data.basedOn })
})
