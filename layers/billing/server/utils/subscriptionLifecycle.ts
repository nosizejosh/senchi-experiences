/**
 * Subscription Lifecycle Manager
 * 
 * Handles subscription status changes: upgrades, downgrades, cancellations.
 */

import { eq } from 'drizzle-orm'
import { subscription } from '#layers/billing/../../server/database/schema'
import { useDB } from '#layers/billing/../../server/utils/db'
import { getPlan, isValidPlan } from './plans'
import { assignPlanToUser, getUserSubscription } from './subscriptionManager'

export interface SubscriptionChangeResult {
  success: boolean
  previousPlan: string | null
  newPlan: string
  changeType: 'upgrade' | 'downgrade' | 'same'
  effectiveImmediately: boolean
  error?: string
}

/**
 * Determine if a plan change is an upgrade or downgrade
 */
export function getChangeType(fromPlan: string, toPlan: string): 'upgrade' | 'downgrade' | 'same' {
  if (fromPlan === toPlan) return 'same'
  
  const from = getPlan(fromPlan)
  const to = getPlan(toPlan)
  
  if (!from || !to) return 'same'
  
  // Compare by price (higher price = upgrade)
  if (to.price > from.price) return 'upgrade'
  if (to.price < from.price) return 'downgrade'
  
  return 'same'
}

/**
 * Handle plan upgrade
 * - Immediate access to new features
 * - Prorated billing handled by payment provider
 */
export async function handleUpgrade(
  orgId: string,
  newPlanName: string,
  options: {
    stripeSubscriptionId?: string
    periodStart?: Date
    periodEnd?: Date
  } = {}
): Promise<SubscriptionChangeResult> {
  if (!isValidPlan(newPlanName)) {
    return {
      success: false,
      previousPlan: null,
      newPlan: newPlanName,
      changeType: 'same',
      effectiveImmediately: false,
      error: `Invalid plan: ${newPlanName}`
    }
  }
  
  const currentSub = await getUserSubscription(orgId)
  const previousPlan = currentSub?.plan || 'free'
  const changeType = getChangeType(previousPlan, newPlanName)
  
  if (changeType !== 'upgrade') {
    return {
      success: false,
      previousPlan,
      newPlan: newPlanName,
      changeType,
      effectiveImmediately: false,
      error: 'This is not an upgrade. Use handleDowngrade for downgrades.'
    }
  }
  
  // Upgrades are immediate
  await assignPlanToUser(orgId, newPlanName, {
    status: 'active',
    stripeSubscriptionId: options.stripeSubscriptionId,
    periodStart: options.periodStart,
    periodEnd: options.periodEnd,
    // Clear trial info on upgrade
    trialStart: undefined,
    trialEnd: undefined
  })
  
  console.log(`[subscriptionLifecycle] Upgraded org ${orgId} from ${previousPlan} to ${newPlanName}`)
  
  return {
    success: true,
    previousPlan,
    newPlan: newPlanName,
    changeType: 'upgrade',
    effectiveImmediately: true
  }
}

/**
 * Handle plan downgrade
 * - Access continues until current period ends
 * - New limits apply at period end
 */
export async function handleDowngrade(
  orgId: string,
  newPlanName: string,
  options: {
    effectiveDate?: Date // When the downgrade takes effect
    stripeSubscriptionId?: string
  } = {}
): Promise<SubscriptionChangeResult> {
  if (!isValidPlan(newPlanName)) {
    return {
      success: false,
      previousPlan: null,
      newPlan: newPlanName,
      changeType: 'same',
      effectiveImmediately: false,
      error: `Invalid plan: ${newPlanName}`
    }
  }
  
  const currentSub = await getUserSubscription(orgId)
  const previousPlan = currentSub?.plan || 'free'
  const changeType = getChangeType(previousPlan, newPlanName)
  
  if (changeType !== 'downgrade') {
    return {
      success: false,
      previousPlan,
      newPlan: newPlanName,
      changeType,
      effectiveImmediately: false,
      error: 'This is not a downgrade. Use handleUpgrade for upgrades.'
    }
  }
  
  const db = await useDB()
  
  // For downgrades, we schedule the change for period end
  // The current plan remains active until then
  if (options.effectiveDate && options.effectiveDate > new Date()) {
    // Schedule downgrade - keep current plan but mark cancelAtPeriodEnd
    await db
      .update(subscription)
      .set({
        cancelAtPeriodEnd: true,
        // Store the new plan in metadata or a separate field
        // For now, we'll handle this via webhook when period ends
      })
      .where(eq(subscription.referenceId, orgId))
    
    console.log(`[subscriptionLifecycle] Scheduled downgrade for org ${orgId} from ${previousPlan} to ${newPlanName} at ${options.effectiveDate}`)
    
    return {
      success: true,
      previousPlan,
      newPlan: newPlanName,
      changeType: 'downgrade',
      effectiveImmediately: false
    }
  }
  
  // Immediate downgrade (e.g., from webhook at period end)
  await assignPlanToUser(orgId, newPlanName, {
    status: 'active',
    stripeSubscriptionId: options.stripeSubscriptionId
  })
  
  console.log(`[subscriptionLifecycle] Downgraded org ${orgId} from ${previousPlan} to ${newPlanName}`)
  
  return {
    success: true,
    previousPlan,
    newPlan: newPlanName,
    changeType: 'downgrade',
    effectiveImmediately: true
  }
}

/**
 * Handle subscription cancellation
 * - Access continues until period end
 * - Then downgrades to free plan
 */
export async function handleCancellation(
  orgId: string,
  options: {
    cancelAtPeriodEnd?: boolean // If true, access until period end
    periodEnd?: Date
  } = {}
): Promise<{ success: boolean; accessUntil: Date | null }> {
  const db = await useDB()
  const currentSub = await getUserSubscription(orgId)
  
  if (!currentSub) {
    return { success: false, accessUntil: null }
  }
  
  if (options.cancelAtPeriodEnd && options.periodEnd) {
    // Cancel at period end - user keeps access until then
    await db
      .update(subscription)
      .set({
        status: 'canceled',
        cancelAtPeriodEnd: true,
        periodEnd: options.periodEnd
      })
      .where(eq(subscription.referenceId, orgId))
    
    console.log(`[subscriptionLifecycle] Canceled subscription for org ${orgId}, access until ${options.periodEnd}`)
    
    return {
      success: true,
      accessUntil: options.periodEnd
    }
  }
  
  // Immediate cancellation - downgrade to free
  await assignPlanToUser(orgId, 'free', {
    status: 'active'
  })
  
  console.log(`[subscriptionLifecycle] Immediately canceled subscription for org ${orgId}, downgraded to free`)
  
  return {
    success: true,
    accessUntil: null
  }
}

/**
 * Handle payment failure (past_due status)
 */
export async function handlePaymentFailure(
  orgId: string,
  options: {
    periodEnd?: Date
  } = {}
): Promise<void> {
  const db = await useDB()
  
  await db
    .update(subscription)
    .set({
      status: 'past_due'
    })
    .where(eq(subscription.referenceId, orgId))
  
  console.log(`[subscriptionLifecycle] Payment failed for org ${orgId}, status set to past_due`)
}

/**
 * Handle successful payment (recover from past_due)
 */
export async function handlePaymentSuccess(
  orgId: string,
  options: {
    periodStart?: Date
    periodEnd?: Date
  } = {}
): Promise<void> {
  const db = await useDB()
  
  await db
    .update(subscription)
    .set({
      status: 'active',
      periodStart: options.periodStart,
      periodEnd: options.periodEnd
    })
    .where(eq(subscription.referenceId, orgId))
  
  console.log(`[subscriptionLifecycle] Payment succeeded for org ${orgId}, status restored to active`)
}
