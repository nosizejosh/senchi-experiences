import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { codeChangeHistory, codeSettingsHistory, getCodeSettings } from '../../../utils/codeSettings'
import { DEFAULT_CODE_SETTINGS } from '../../../../shared/utils/codes'

/**
 * GET /api/admin/codes/settings — the gift card, referral and affiliate
 * settings (D170, D171) with their version (`updatedAt`, sent back on save),
 * the first values and the history of changes, with offer codes' and
 * affiliates' changes (D171). Sys-admins only.
 */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const current = await getCodeSettings({ fresh: true })
  return { ...current, defaults: DEFAULT_CODE_SETTINGS, history: await codeSettingsHistory(), offerHistory: await codeChangeHistory('promo:'), affiliateHistory: await codeChangeHistory('affiliate:') }
})
