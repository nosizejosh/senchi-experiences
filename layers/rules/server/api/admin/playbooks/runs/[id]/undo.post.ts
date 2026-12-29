import { requireMoneyAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { undoRun } from '../../../../../playbooks/run'

/** POST /api/admin/playbooks/runs/:id/undo — puts back what stood before a playbook acted (#1089, D449). A sys-admin with two-step sign-in: it can give a company its credit back (D254) */
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  return undoRun(routeId(event), me.id)
})
