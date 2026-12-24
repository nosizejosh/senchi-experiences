import { asc, eq } from 'drizzle-orm'
import { organization } from '../../../database/schema'
import { getAdminDB } from '../../../utils/db-admin'
import { requireSysAdmin } from '../../../../layers/payments/server/utils/requireSysAdmin'
import { applicationsToReview } from '../../../utils/orgApplications'

/** GET /api/admin/organizations/applications — businesses that signed themselves up and aren't approved, the longest-waiting first (#68, D291). Sys-admins. */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const [applications, hosts] = await Promise.all([
    applicationsToReview(),
    // Who a guide, cook or maker can work with (#138)
    getAdminDB().select({ id: organization.id, name: organization.name }).from(organization).where(eq(organization.isHost, true)).orderBy(asc(organization.createdAt))
  ])
  return { applications, hosts }
})
