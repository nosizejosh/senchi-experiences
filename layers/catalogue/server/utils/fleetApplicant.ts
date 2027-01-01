import { and, eq } from 'drizzle-orm'
import { orgApplication } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import type { ApplicationStatus } from '../../../shared/shared/utils/orgApplication'

/** Somebody with cars who has applied to hire them out and isn't a partner yet (#1120, D530): where their application stands and the area they gave, or null. Apart from the store, which the application's own code needs */
export async function carApplicant(orgId: string): Promise<{ status: ApplicationStatus, homeArea: string | null } | null> {
  const [a] = await getAdminDB().select({ status: orgApplication.status, homeArea: orgApplication.homeArea }).from(orgApplication).where(and(eq(orgApplication.organizationId, orgId), eq(orgApplication.kind, 'rides'))).limit(1)
  return a ? { status: a.status as ApplicationStatus, homeArea: a.homeArea } : null
}
export const NOT_TAKING_CARS = 'We aren\'t taking on car owners just now. What you\'ve filled in is kept.'
