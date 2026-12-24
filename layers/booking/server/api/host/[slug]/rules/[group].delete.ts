import { z } from '../../../../../../shared/app/utils/zod'
import { clearHostRules } from '~~/server/utils/ruleSettings'
import { clearPublicCaches } from '../../../../../../catalogue/server/utils/publicCache'
import { hostRulesAccess } from '../../../../utils/hostRules'

const body = z.object({ reason: z.string().max(300), basedOn: z.string().max(40) })

/**
 * DELETE /api/host/:slug/rules/:group — the host's owner (or a sys-admin)
 * with two-step sign-in (#658, D271): this host follows the platform's again.
 * A reason and the version read (409); audited `rules.host_settings_cleared`.
 */
export default defineEventHandler(async (event) => {
  const { g, org, user } = await hostRulesAccess(event, { write: true })
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Send a reason and the version you read' })
  const saved = await clearHostRules(g, org.id, { userId: user.id, reason: b.data.reason, basedOn: b.data.basedOn })
  // The occasion pages say the host's own group size (#674)
  await clearPublicCaches()
  return saved
})
