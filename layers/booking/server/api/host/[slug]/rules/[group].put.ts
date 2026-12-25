import { z } from '../../../../../../shared/app/utils/zod'
import { saveRules } from '~~/server/utils/ruleSettings'
import { clearPublicCaches } from '../../../../../../catalogue/server/utils/publicCache'
import { hostPayProblem } from '../../../../utils/hostStops'
import { hostRulesAccess } from '../../../../utils/hostRules'

const body = z.object({ settings: z.record(z.string(), z.unknown()), reason: z.string().max(300), basedOn: z.string().max(40).nullable() })

/**
 * PUT /api/host/:slug/rules/:group — the host's owner (or a sys-admin) with
 * two-step sign-in (#658, D271): this host's own values for a host rule,
 * every field in bounds (422), a reason and the version read (409; null
 * while it follows the platform's). Audited `rules.settings_changed`;
 * forward only.
 */
export default defineEventHandler(async (event) => {
  const { g, org, user } = await hostRulesAccess(event, { write: true })
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Send the settings, a reason and the version you read' })
  const refused = hostPayProblem(g, b.data.settings)
  if (refused) throw createError({ statusCode: 409, statusMessage: refused })
  const saved = await saveRules(g, b.data.settings, { userId: user.id, reason: b.data.reason, basedOn: b.data.basedOn, host: org.id })
  // The occasion pages say the host's own group size (#674)
  await clearPublicCaches()
  return saved
})
