import { z } from '../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { askHelpWithDefaults } from '../../../../shared/utils/askHelp'
import { saveAskHelpSettings } from '../../../utils/askHelpService'

const body = z.object({ settings: z.record(z.string(), z.unknown()), reason: z.string().max(300), basedOn: z.string().max(40).nullable() })

/**
 * PUT /api/admin/ask-help — Ask Help's cap, alert, daily limit and who is
 * offered it (#666, D267, D269). Money from 82Brands profit, so a sys-admin
 * with two-step sign-in, a reason, every field present and in bounds (422)
 * and the version read (409), as the concierge's and tax settings are saved.
 */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Send the settings, a reason and the version you read' })
  const keys = ['capCedis', 'alertPercent', 'perPersonPerDay', 'testers', 'hosts', 'partners']
  const missing = keys.filter(k => !(k in b.data.settings))
  if (missing.length) throw createError({ statusCode: 422, statusMessage: `Send every setting: ${missing.join(', ')} missing` })
  const raw = b.data.settings
  // Wrong kinds are refused, not quietly replaced by the defaults
  const next = { ...askHelpWithDefaults(raw), ...Object.fromEntries(keys.map(k => [k, raw[k]])) } as ReturnType<typeof askHelpWithDefaults>
  return await saveAskHelpSettings(next, { userId: user.id, reason: b.data.reason, basedOn: b.data.basedOn })
})
