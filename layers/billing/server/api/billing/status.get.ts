/**
 * Get current user's organization subscription status
 * Requires authentication
 * 
 * Checks the active organization's subscription (org-based billing)
 */

import { getAuthSession } from '#layers/billing/../../server/utils/auth'
import { getUserPlanDetails } from '#layers/billing/server/utils/subscriptionManager'

export default defineEventHandler(async (event) => {
  // Get authenticated user
  const session = await getAuthSession(event)
  
  if (!session || !session.user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized'
    })
  }
  
  // Get active organization ID from session
  // Cast to extended session type that includes activeOrganizationId
  const activeOrgId = (session.session as { activeOrganizationId?: string })?.activeOrganizationId
  
  // If no active org, check if user has any orgs
  if (!activeOrgId) {
    // User might not have selected an org yet - this is valid for new users
    // Allow access but indicate no org subscription
    return {
      success: true,
      data: {
        isValid: true, // Allow access - they need to create/select an org first
        reason: 'No active organization',
        needsOrgSelection: true
      }
    }
  }
  
  // Get org's plan details (subscription is tied to org, not user)
  const planDetails = await getUserPlanDetails(activeOrgId)
  
  if (!planDetails) {
    return {
      success: true,
      data: {
        isValid: false,
        reason: 'No subscription found for organization'
      }
    }
  }
  
  return {
    success: true,
    data: {
      isValid: planDetails.isActive,
      subscription: planDetails.subscription,
      plan: planDetails.plan,
      features: planDetails.features
    }
  }
})
