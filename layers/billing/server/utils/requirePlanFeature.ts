/**
 * Plan Feature Middleware - Layer 1 of Permission System
 * 
 * Checks if the organization's plan includes a specific feature.
 * Use this to gate API routes that require specific plan features.
 * 
 * @example
 * ```ts
 * // In an API route
 * export default defineEventHandler(async (event) => {
 *   await requirePlanFeature(event, 'api_access')
 *   // ... rest of handler
 * })
 * ```
 * 
 * @see billing-tenant-permissions-architecture.md
 */

import type { H3Event } from 'h3'
import { getAuthSession } from '#layers/billing/../../server/utils/auth'
import { getUserPlanDetails } from './subscriptionManager'
import { planHasFeature, type FeatureKey } from './features'

export interface PlanFeatureCheckResult {
  allowed: boolean
  planName: string
  planStatus: string
  feature: FeatureKey
  reason?: string
}

/**
 * Require that the organization's plan includes a specific feature
 * Throws a 403 error if the feature is not available
 * 
 * @param event - H3 event
 * @param feature - Feature key to check
 * @returns Plan details if check passes
 * @throws 401 if not authenticated
 * @throws 402 if subscription is inactive
 * @throws 403 if feature not included in plan
 */
export async function requirePlanFeature(
  event: H3Event,
  feature: FeatureKey
): Promise<PlanFeatureCheckResult> {
  const session = await getAuthSession(event)
  
  if (!session?.user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized',
      message: 'Authentication required'
    })
  }

  // Get active organization ID from session
  const activeOrgId = (session.session as { activeOrganizationId?: string })?.activeOrganizationId

  if (!activeOrgId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Bad Request',
      message: 'No active organization. Please select an organization.'
    })
  }

  // Get the organization's plan details
  const planDetails = await getUserPlanDetails(activeOrgId)
  const planName = planDetails?.subscription?.plan || 'free'
  const planStatus = planDetails?.subscription?.status || 'active'

  // Check if subscription is active
  const activeStatuses = ['active', 'trialing']
  if (planName !== 'free' && !activeStatuses.includes(planStatus)) {
    throw createError({
      statusCode: 402,
      statusMessage: 'Payment Required',
      message: `Subscription is ${planStatus}. Please update your payment method.`
    })
  }

  // Check if plan includes the feature
  const hasFeature = planHasFeature(planName, feature)

  if (!hasFeature) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: `This feature requires a higher plan. Current plan: ${planName}. Required feature: ${feature}`
    })
  }

  return {
    allowed: true,
    planName,
    planStatus,
    feature
  }
}

/**
 * Check if the organization's plan includes a feature (non-throwing version)
 * Returns a result object instead of throwing
 * 
 * @param event - H3 event
 * @param feature - Feature key to check
 * @returns Check result with allowed status and details
 */
export async function checkPlanFeature(
  event: H3Event,
  feature: FeatureKey
): Promise<PlanFeatureCheckResult> {
  try {
    const session = await getAuthSession(event)
    
    if (!session?.user) {
      return {
        allowed: false,
        planName: 'unknown',
        planStatus: 'unknown',
        feature,
        reason: 'Not authenticated'
      }
    }

    const activeOrgId = (session.session as { activeOrganizationId?: string })?.activeOrganizationId

    if (!activeOrgId) {
      return {
        allowed: false,
        planName: 'unknown',
        planStatus: 'unknown',
        feature,
        reason: 'No active organization'
      }
    }

    const planDetails = await getUserPlanDetails(activeOrgId)
    const planName = planDetails?.subscription?.plan || 'free'
    const planStatus = planDetails?.subscription?.status || 'active'

    const activeStatuses = ['active', 'trialing']
    if (planName !== 'free' && !activeStatuses.includes(planStatus)) {
      return {
        allowed: false,
        planName,
        planStatus,
        feature,
        reason: `Subscription is ${planStatus}`
      }
    }

    const hasFeature = planHasFeature(planName, feature)

    return {
      allowed: hasFeature,
      planName,
      planStatus,
      feature,
      reason: hasFeature ? undefined : `Feature not included in ${planName} plan`
    }
  } catch (error) {
    return {
      allowed: false,
      planName: 'unknown',
      planStatus: 'unknown',
      feature,
      reason: error instanceof Error ? error.message : 'Unknown error'
    }
  }
}
