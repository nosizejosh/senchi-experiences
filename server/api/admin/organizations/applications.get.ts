import { requireSysAdmin } from '../../../../layers/payments/server/utils/requireSysAdmin'
import { applicationsToReview } from '../../../utils/orgApplications'

/** GET /api/admin/organizations/applications — businesses that signed themselves up and aren't approved, the longest-waiting first (#68, D291). Sys-admins. */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { applications: await applicationsToReview() }
})
