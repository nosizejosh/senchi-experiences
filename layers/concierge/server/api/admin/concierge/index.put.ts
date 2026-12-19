import { z } from '../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { conciergeWithDefaults } from '../../../../shared/utils/concierge'
import { saveConciergeSettings } from '../../../utils/conciergeService'

const body = z.object({ settings: z.record(z.string(), z.unknown()), reason: z.string().max(300), basedOn: z.string().max(40).nullable() })

/**
 * PUT /api/admin/concierge — the cap and the rates (#61, D251). Money paid from
 * 82Brands profit, so a sys-admin with two-step sign-in, a reason, values in
 * bounds (422) and the version read (409), as the tax settings are saved.
 */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Send the settings, a reason and the version you read' })
  return await saveConciergeSettings(conciergeWithDefaults(b.data.settings), { userId: user.id, reason: b.data.reason, basedOn: b.data.basedOn })
})
