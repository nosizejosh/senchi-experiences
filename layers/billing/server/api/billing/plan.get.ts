/**
 * Get organization's plan details
 * 
 * Returns the subscription and plan info for an organization.
 * Used by usePlanFeatures composable to check features/limits.
 */

import { getAuthSession } from '#layers/billing/../../server/utils/auth'
import { getUserSubscription } from '#layers/billing/server/utils/subscriptionManager'
import { getPlan } from '#layers/billing/server/utils/plans'

export default defineEventHandler(async (event) => {
  const session = await getAuthSession(event)
  
  if (!session?.user) {
    throw createError({
      statusCode: 401,
      message: 'Unauthorized'
    })
  }

  const query = getQuery(event)
  const orgId = query.orgId as string | undefined

  if (!orgId) {
    throw createError({
      statusCode: 400,
      message: 'Organization ID is required'
    })
  }

  // Get subscription for the organization (referenceId = orgId)
  const subscription = await getUserSubscription(orgId)

  if (!subscription) {
    // No subscription = free plan
    const freePlan = getPlan('free')
    return {
      subscription: null,
      plan: freePlan ? {
        name: freePlan.name,
        displayName: freePlan.displayName,
        features: freePlan.features
      } : null
    }
  }

  // Get plan definition
  const plan = getPlan(subscription.plan)

  return {
    subscription: {
      plan: subscription.plan,
      status: subscription.status,
      trialEnd: subscription.trialEnd?.toISOString(),
      periodEnd: subscription.periodEnd?.toISOString()
    },
    plan: plan ? {
      name: plan.name,
      displayName: plan.displayName,
      features: plan.features
    } : null
  }
})
