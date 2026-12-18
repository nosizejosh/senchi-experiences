import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { getTaxSettings, taxSettingsHistory } from '../../../utils/taxSettings'
import { DEFAULT_TAX_SETTINGS } from '../../../../shared/utils/tax'

/** GET /api/admin/taxes — the tax and withholding settings (D215, D216), their version, first values and history. Sys-admins only */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { ...(await getTaxSettings({ fresh: true })), defaults: DEFAULT_TAX_SETTINGS, history: await taxSettingsHistory() }
})
