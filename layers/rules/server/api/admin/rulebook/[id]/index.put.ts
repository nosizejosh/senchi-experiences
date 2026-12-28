import { z } from '../../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { saveRule } from '../../../../utils/rulebook'

const body = z.object({ settings: z.record(z.string(), z.unknown()), reason: z.string().max(300), basedOn: z.string().max(40).nullable() })

/**
 * PUT /api/admin/rulebook/:id — changes a rule's limits and levels (#1086,
 * D267, D430): a sys-admin with two-step sign-in, a reason, every value inside
 * its bounds (422) and the version read (409). Level 2 is refused until enough
 * of the rule's responses were accepted unchanged (409). Applied forward only.
 */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Send the settings, a reason and the version you read' })
  return saveRule(getRouterParam(event, 'id'), b.data.settings, { userId: user.id, reason: b.data.reason, basedOn: b.data.basedOn })
})
