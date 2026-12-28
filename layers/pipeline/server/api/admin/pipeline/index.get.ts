import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { leadOwners, listLeads, pipelineFail, pipelineMeasures } from '../../../utils/leads'
import { PIPELINE_RULES } from '../../../../shared/utils/pipelineRules'

/** GET /api/admin/pipeline — every lead, who can own one, the settings the page reads by, and the measures R13 and R14 use (#1095, D439, D440). Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  try {
    const [list, owners, rules, measures] = await Promise.all([listLeads(), leadOwners(), rulesNow(PIPELINE_RULES), pipelineMeasures()])
    return { ...list, owners: owners.map(o => ({ id: o.id, name: o.name })), today: new Date().toISOString().slice(0, 10), soonDays: rules.soonDays, closedDays: rules.closedDays, importRows: rules.importRows, measures }
  }
  catch (err) {
    pipelineFail(err)
  }
})
