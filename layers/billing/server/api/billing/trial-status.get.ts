/**
 * Get Trial Status API
 * 
 * Returns the current trial status for the authenticated user's organization.
 */

import { getAuthSession } from '#layers/billing/../../server/utils/auth'
import { getTrialStatus } from '../../utils/trialManager'

export default defineEventHandler(async (event) => {
  const session = await getAuthSession(event)
  
  if (!session?.user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized'
    })
  }
  
  const activeOrgId = (session.session as { activeOrganizationId?: string })?.activeOrganizationId
  
  if (!activeOrgId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'No active organization'
    })
  }
  
  const trialStatus = await getTrialStatus(activeOrgId)
  
  return trialStatus
})
