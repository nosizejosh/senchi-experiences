import { requireAuth } from '~~/server/utils/auth'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { SPLIT_BOUNDS, SPLIT_DEFAULTS, SPLIT_LABELS } from '../../../../shared/utils/split'
import { clearSplitSettings, getSplitSettingsWithMeta } from '../../../utils/splitSettings'

/**
 * GET /api/admin/split-settings — sys-admins only (#548, D191). The
 * split-payment numbers now, the defaults, their bounds and labels, and when
 * they were last saved.
 */
export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  if (!isSystemAdmin(user.role)) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  clearSplitSettings()
  const { settings, updatedAt } = await getSplitSettingsWithMeta()
  setHeader(event, 'cache-control', 'no-store')
  return { settings, defaults: SPLIT_DEFAULTS, bounds: SPLIT_BOUNDS, labels: SPLIT_LABELS, updatedAt }
})
