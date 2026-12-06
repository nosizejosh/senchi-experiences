import { requireAuth } from '~~/server/utils/auth'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { DEFAULT_WEIGHTS, WEIGHT_LABELS } from '../../../../shared/utils/staySuggest'

/**
 * GET /api/admin/suggestions — sys-admins only (#216). The points the stay
 * suggestions give now, the defaults, what each one means, and when they
 * were last changed.
 */
export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  if (!isSystemAdmin(user.role)) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  clearSuggestWeights()
  const { weights, updatedAt } = await getSuggestWeightsWithMeta()
  return { weights, defaults: DEFAULT_WEIGHTS, labels: WEIGHT_LABELS, updatedAt }
})
