import { requireMoneyAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { acceptRun } from '../../../../../playbooks/run'

/** POST /api/admin/playbooks/runs/:id/accept — does what a level 1 task suggests, as it is written; changed since, it is written again and nothing is done (409) (#1089, D449). A sys-admin with two-step sign-in, as for a rule */
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  return acceptRun(routeId(event), me.id)
})
