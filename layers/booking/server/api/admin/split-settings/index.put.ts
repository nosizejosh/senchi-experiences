import { platformSetting } from '~~/server/database/schema'
import { requireAuth } from '~~/server/utils/auth'
import { getAdminDB } from '~~/server/utils/db-admin'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { trace } from '~~/layers/activity/server/utils/trace'
import { fieldsChanged } from '~~/layers/activity/shared/utils/activity'
import { checkSplitSettings, type SplitSettings } from '../../../../shared/utils/split'
import { requireTwoStep } from '../../../utils/twoStep'
import { SPLIT_SETTINGS_KEY, clearSplitSettings, getSplitSettings } from '../../../utils/splitSettings'

/**
 * PUT /api/admin/split-settings — sys-admins with two-step sign-in only
 * (#548, D191, D61). Saves the split-payment numbers: every key a whole
 * number inside its bounds (`checkSplitSettings()`), else 400 and nothing
 * changes. They apply to splits started and group bookings made from the
 * next minute; splits already set keep their deadline. Audited with each
 * change, old and new.
 */
export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  if (!isSystemAdmin(user.role)) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  await requireTwoStep(user.id, 'change the split-payment settings')
  const checked = checkSplitSettings(await readBody(event).catch(() => null))
  if ('error' in checked) throw createError({ statusCode: 400, statusMessage: checked.error })
  // The saved row, not this process's cached copy, so the audit lists the real changes
  clearSplitSettings()
  const before = await getSplitSettings()
  const next = checked.settings
  await getAdminDB().insert(platformSetting).values({ key: SPLIT_SETTINGS_KEY, value: next, updatedBy: user.id })
    .onConflictDoUpdate({ target: platformSetting.key, set: { value: next, updatedBy: user.id, updatedAt: new Date() } })
  clearSplitSettings()
  const changed = (Object.keys(next) as Array<keyof SplitSettings>).filter(k => next[k] !== before[k]).map(k => `${k}: ${before[k]} → ${next[k]}`)
  await trace({ action: 'split.settings.update', userId: user.id, subject: { type: 'platform_setting', id: SPLIT_SETTINGS_KEY }, change: fieldsChanged({ ...before }, { ...next }, Object.keys(next)) })
  return { ok: true, settings: next, changed }
})
