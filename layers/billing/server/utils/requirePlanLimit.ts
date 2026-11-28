/**
 * Plan Limit Middleware - Layer 2 of Permission System
 * 
 * Checks if the organization is within its plan limits.
 * Use this to enforce quotas like max projects, max users, max storage.
 * 
 * @example
 * ```ts
 * // In an API route for creating a project
 * export default defineEventHandler(async (event) => {
 *   const currentProjectCount = await getProjectCount(orgId)
 *   await requirePlanLimit(event, 'maxProjects', currentProjectCount)
 *   // ... create project
 * })
 * ```
 * 
 * @see billing-tenant-permissions-architecture.md
 */

import type { H3Event } from 'h3'
import { getAuthSession } from '#layers/billing/../../server/utils/auth'
import { getUserPlanDetails } from './subscriptionManager'
import { getPlan } from './plans'

export type LimitKey = 'maxProjects' | 'maxUsers' | 'maxStorage'

export interface PlanLimitCheckResult {
  allowed: boolean
  planName: string
  limitKey: LimitKey
  currentUsage: number
  maxAllowed: number | 'unlimited'
  remaining: number | 'unlimited'
  reason?: string
}

/**
 * Require that the organization is within its plan limits
 * Throws a 403 error if the limit is exceeded
 * 
 * @param event - H3 event
 * @param limitKey - Limit to check (maxProjects, maxUsers, maxStorage)
 * @param currentUsage - Current usage count
 * @returns Limit check result if within limits
 * @throws 401 if not authenticated
 * @throws 403 if limit exceeded
 */
export async function requirePlanLimit(
  event: H3Event,
  limitKey: LimitKey,
  currentUsage: number
): Promise<PlanLimitCheckResult> {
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
  
  if (!planDetails) {
    // No subscription found, use free plan limits
    const planName = 'free'
    const plan = getPlan(planName)
    
    if (!plan) {
      throw createError({
        statusCode: 500,
        statusMessage: 'Internal Server Error',
        message: 'Default plan not found'
      })
    }
    
    const maxAllowed = plan.features[limitKey] as number | undefined
    
    if (maxAllowed === undefined || maxAllowed === -1) {
      return {
        allowed: true,
        planName,
        limitKey,
        currentUsage,
        maxAllowed: 'unlimited',
        remaining: 'unlimited'
      }
    }
    
    const isWithinLimit = currentUsage < maxAllowed
    
    if (!isWithinLimit) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Forbidden',
        message: `Plan limit reached. Maximum ${formatLimitName(limitKey)}: ${maxAllowed}. Current usage: ${currentUsage}. Please upgrade your plan.`
      })
    }
    
    return {
      allowed: true,
      planName,
      limitKey,
      currentUsage,
      maxAllowed,
      remaining: maxAllowed - currentUsage
    }
  }
  
  const planName = planDetails.subscription?.plan || 'free'
  const plan = getPlan(planName)

  if (!plan) {
    throw createError({
      statusCode: 500,
      statusMessage: 'Internal Server Error',
      message: `Unknown plan: ${planName}`
    })
  }

  // Get the limit value from plan features
  const maxAllowed = plan.features[limitKey] as number | undefined

  // -1 or undefined means unlimited
  if (maxAllowed === undefined || maxAllowed === -1) {
    return {
      allowed: true,
      planName,
      limitKey,
      currentUsage,
      maxAllowed: 'unlimited',
      remaining: 'unlimited'
    }
  }

  // Check if within limit (currentUsage < maxAllowed means we can add one more)
  const isWithinLimit = currentUsage < maxAllowed

  if (!isWithinLimit) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: `Plan limit reached. Maximum ${formatLimitName(limitKey)}: ${maxAllowed}. Current usage: ${currentUsage}. Please upgrade your plan.`
    })
  }

  return {
    allowed: true,
    planName,
    limitKey,
    currentUsage,
    maxAllowed,
    remaining: maxAllowed - currentUsage
  }
}

/**
 * Check if the organization is within its plan limits (non-throwing version)
 * Returns a result object instead of throwing
 * 
 * @param event - H3 event
 * @param limitKey - Limit to check
 * @param currentUsage - Current usage count
 * @returns Check result with allowed status and details
 */
export async function checkPlanLimit(
  event: H3Event,
  limitKey: LimitKey,
  currentUsage: number
): Promise<PlanLimitCheckResult> {
  try {
    const session = await getAuthSession(event)
    
    if (!session?.user) {
      return {
        allowed: false,
        planName: 'unknown',
        limitKey,
        currentUsage,
        maxAllowed: 0,
        remaining: 0,
        reason: 'Not authenticated'
      }
    }

    const activeOrgId = (session.session as { activeOrganizationId?: string })?.activeOrganizationId

    if (!activeOrgId) {
      return {
        allowed: false,
        planName: 'unknown',
        limitKey,
        currentUsage,
        maxAllowed: 0,
        remaining: 0,
        reason: 'No active organization'
      }
    }

    const planDetails = await getUserPlanDetails(activeOrgId)
    const planName = planDetails?.subscription?.plan || 'free'
    const plan = getPlan(planName)

    if (!plan) {
      return {
        allowed: false,
        planName,
        limitKey,
        currentUsage,
        maxAllowed: 0,
        remaining: 0,
        reason: `Unknown plan: ${planName}`
      }
    }

    const maxAllowed = plan.features[limitKey] as number | undefined

    // -1 or undefined means unlimited
    if (maxAllowed === undefined || maxAllowed === -1) {
      return {
        allowed: true,
        planName,
        limitKey,
        currentUsage,
        maxAllowed: 'unlimited',
        remaining: 'unlimited'
      }
    }

    const isWithinLimit = currentUsage < maxAllowed

    return {
      allowed: isWithinLimit,
      planName,
      limitKey,
      currentUsage,
      maxAllowed,
      remaining: Math.max(0, maxAllowed - currentUsage),
      reason: isWithinLimit ? undefined : `Limit exceeded: ${currentUsage}/${maxAllowed}`
    }
  } catch (error) {
    return {
      allowed: false,
      planName: 'unknown',
      limitKey,
      currentUsage,
      maxAllowed: 0,
      remaining: 0,
      reason: error instanceof Error ? error.message : 'Unknown error'
    }
  }
}

/**
 * Get all limits for an organization
 */
export async function getOrgLimits(event: H3Event): Promise<Record<LimitKey, { max: number | 'unlimited'; current?: number }>> {
  const session = await getAuthSession(event)
  
  if (!session?.user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized'
    })
  }

  const activeOrgId = (session.session as { activeOrganizationId?: string })?.activeOrganizationId

  if (!activeOrgId) {
    // Return free plan limits as default
    const freePlan = getPlan('free')
    return {
      maxProjects: { max: freePlan?.features.maxProjects || 3 },
      maxUsers: { max: freePlan?.features.maxUsers || 1 },
      maxStorage: { max: freePlan?.features.maxStorage || 100 }
    }
  }

  const planDetails = await getUserPlanDetails(activeOrgId)
  const planName = planDetails?.subscription?.plan || 'free'
  const plan = getPlan(planName)

  if (!plan) {
    const freePlan = getPlan('free')
    return {
      maxProjects: { max: freePlan?.features.maxProjects || 3 },
      maxUsers: { max: freePlan?.features.maxUsers || 1 },
      maxStorage: { max: freePlan?.features.maxStorage || 100 }
    }
  }

  return {
    maxProjects: { 
      max: plan.features.maxProjects === -1 ? 'unlimited' : (plan.features.maxProjects || 3)
    },
    maxUsers: { 
      max: plan.features.maxUsers === -1 ? 'unlimited' : (plan.features.maxUsers || 1)
    },
    maxStorage: { 
      max: plan.features.maxStorage === -1 ? 'unlimited' : (plan.features.maxStorage || 100)
    }
  }
}

/**
 * Format limit key for display
 */
function formatLimitName(limitKey: LimitKey): string {
  switch (limitKey) {
    case 'maxProjects': return 'projects'
    case 'maxUsers': return 'team members'
    case 'maxStorage': return 'storage (MB)'
    default: return limitKey
  }
}
