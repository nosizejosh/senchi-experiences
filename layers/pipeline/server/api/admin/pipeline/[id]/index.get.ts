import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { leadOwners, leadPage, pipelineFail } from '../../../../utils/leads'
import { PIPELINE_RULES } from '../../../../../shared/utils/pipelineRules'

/** GET /api/admin/pipeline/:id — one lead, its quotes and the time each took, the requests that could be linked, the hosts it could become a Company of, and the Company it is (#1095, D439, D440). Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  try {
    const [page, owners, rules] = await Promise.all([leadPage(routeId(event)), leadOwners(), rulesNow(PIPELINE_RULES)])
    return { ...page, owners: owners.map(o => ({ id: o.id, name: o.name })), soonDays: rules.soonDays }
  }
  catch (err) {
    pipelineFail(err)
  }
})
