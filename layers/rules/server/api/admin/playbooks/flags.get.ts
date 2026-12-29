import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { flagsUp } from '../../../playbooks/run'

/** GET /api/admin/playbooks/flags — the banners the rules have up now, for the top of every System page (#1089, D449). Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  return flagsUp()
})
