import { z } from 'zod'
import { platformSetting } from '~~/server/database/schema'
import { requireAuth } from '~~/server/utils/auth'
import { getAdminDB } from '~~/server/utils/db-admin'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { DEFAULT_WEIGHTS, type SuggestWeights } from '../../../../shared/utils/staySuggest'

/**
 * PUT /api/admin/suggestions — sys-admins only (#216). Saves the points the
 * stay suggestions give: every key, whole points 0 to 20, the band limits in
 * pesewas with middle not below light. Audited with the old and new values;
 * guests get the new ranking on their next suggestion.
 */
const points = z.number().int().min(0).max(20)
const pesewas = z.number().int().min(0).max(10_000_000)
const body = z.object({
  occasion: points, ownPick: points, feelMatch: points, feelOpposite: points, spendMatch: points, spendBelow: points, spendAbove: points,
  emptyBed: points, emptyBedCap: points, extraUnit: points, tight: points, hostOwn: points, onRequest: points,
  bandLightUpTo: pesewas, bandMiddleUpTo: pesewas
}).strict().refine(w => w.bandMiddleUpTo >= w.bandLightUpTo, 'Middle must end at or above light')

export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  if (!isSystemAdmin(user.role)) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Check the points' })
  const before = await getSuggestWeights()
  const next: SuggestWeights = { ...DEFAULT_WEIGHTS, ...parsed.data }
  await getAdminDB().insert(platformSetting).values({ key: SUGGEST_WEIGHTS_KEY, value: next, updatedBy: user.id })
    .onConflictDoUpdate({ target: platformSetting.key, set: { value: next, updatedBy: user.id, updatedAt: new Date() } })
  clearSuggestWeights()
  const changed = (Object.keys(next) as Array<keyof SuggestWeights>).filter(k => next[k] !== before[k]).map(k => `${k}: ${before[k]} → ${next[k]}`)
  await logAuditEvent({ userId: user.id, category: 'platform', action: 'suggestions.weights.update', targetType: 'platform_setting', targetId: SUGGEST_WEIGHTS_KEY, status: 'success', details: JSON.stringify({ changed }) })
  return { ok: true, weights: next, changed }
})
