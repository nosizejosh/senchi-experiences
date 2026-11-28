/**
 * Trial Manager - Utilities for managing subscription trials
 * 
 * Handles trial period tracking, expiration, and grace periods.
 */

import { eq, and, lt, isNotNull } from 'drizzle-orm'
import { subscription } from '#layers/billing/../../server/database/schema'
import { useDB } from '#layers/billing/../../server/utils/db'
import { getPlan, getEffectiveTrialDays } from './plans'
import { assignPlanToUser } from './subscriptionManager'
import { getGracePeriodDays, areTrialsEnabled } from './trialConfig'

export interface TrialStatus {
  isTrialing: boolean
  trialStart: Date | null
  trialEnd: Date | null
  daysRemaining: number
  isExpired: boolean
  isInGracePeriod: boolean
  gracePeriodEnd: Date | null
}

/**
 * Grace period in days for failed payments (from env config)
 * @deprecated Use getGracePeriodDays() instead for dynamic config
 */
export const GRACE_PERIOD_DAYS = 7 // Kept for backwards compatibility

/**
 * Get trial status for an organization
 */
export async function getTrialStatus(orgId: string): Promise<TrialStatus> {
  const db = await useDB()
  
  const subs = await db
    .select()
    .from(subscription)
    .where(eq(subscription.referenceId, orgId))
    .limit(1)
  
  const sub = subs[0]
  
  if (!sub) {
    return {
      isTrialing: false,
      trialStart: null,
      trialEnd: null,
      daysRemaining: 0,
      isExpired: false,
      isInGracePeriod: false,
      gracePeriodEnd: null
    }
  }
  
  const now = new Date()
  const isTrialing = sub.status === 'trialing'
  const trialEnd = sub.trialEnd ? new Date(sub.trialEnd) : null
  
  let daysRemaining = 0
  let isExpired = false
  
  if (isTrialing && trialEnd) {
    const msRemaining = trialEnd.getTime() - now.getTime()
    daysRemaining = Math.max(0, Math.ceil(msRemaining / (1000 * 60 * 60 * 24)))
    isExpired = msRemaining <= 0
  }
  
  // Check grace period for past_due status
  const isInGracePeriod = sub.status === 'past_due'
  let gracePeriodEnd: Date | null = null
  const gracePeriodDays = getGracePeriodDays()
  
  if (isInGracePeriod && sub.periodEnd) {
    gracePeriodEnd = new Date(sub.periodEnd)
    gracePeriodEnd.setDate(gracePeriodEnd.getDate() + gracePeriodDays)
  }
  
  return {
    isTrialing,
    trialStart: sub.trialStart ? new Date(sub.trialStart) : null,
    trialEnd,
    daysRemaining,
    isExpired,
    isInGracePeriod,
    gracePeriodEnd
  }
}

/**
 * Start a trial for an organization
 */
export async function startTrial(
  orgId: string,
  planName: string
): Promise<{ success: boolean; trialEnd: Date | null; error?: string }> {
  // Check if trials are enabled globally
  if (!areTrialsEnabled()) {
    return { success: false, trialEnd: null, error: 'Trials are disabled' }
  }
  
  const plan = getPlan(planName)
  
  if (!plan) {
    return { success: false, trialEnd: null, error: `Invalid plan: ${planName}` }
  }
  
  const trialDays = getEffectiveTrialDays(planName)
  
  if (trialDays <= 0) {
    return { success: false, trialEnd: null, error: `Plan ${planName} does not offer a trial` }
  }
  
  const now = new Date()
  const trialEnd = new Date(now)
  trialEnd.setDate(trialEnd.getDate() + trialDays)
  
  await assignPlanToUser(orgId, planName, {
    status: 'trialing',
    trialStart: now,
    trialEnd: trialEnd
  })
  
  console.log(`[trialManager] Started ${trialDays}-day trial for org ${orgId} on plan ${planName}`)
  
  return { success: true, trialEnd }
}

/**
 * Handle trial expiration - downgrade to free plan
 */
export async function handleTrialExpiration(orgId: string): Promise<void> {
  const db = await useDB()
  
  // Get current subscription
  const subs = await db
    .select()
    .from(subscription)
    .where(eq(subscription.referenceId, orgId))
    .limit(1)
  
  const sub = subs[0]
  
  if (!sub || sub.status !== 'trialing') {
    return
  }
  
  // Check if trial has expired
  if (sub.trialEnd && new Date(sub.trialEnd) <= new Date()) {
    console.log(`[trialManager] Trial expired for org ${orgId}, downgrading to free plan`)
    
    await assignPlanToUser(orgId, 'free', {
      status: 'active',
      trialStart: undefined,
      trialEnd: undefined
    })
  }
}

/**
 * Process all expired trials (run via cron job)
 */
export async function processExpiredTrials(): Promise<{ processed: number }> {
  const db = await useDB()
  const now = new Date()
  
  // Find all trialing subscriptions with expired trial periods
  const expiredTrials = await db
    .select()
    .from(subscription)
    .where(
      and(
        eq(subscription.status, 'trialing'),
        isNotNull(subscription.trialEnd),
        lt(subscription.trialEnd, now)
      )
    )
  
  let processed = 0
  
  for (const sub of expiredTrials) {
    try {
      await handleTrialExpiration(sub.referenceId)
      processed++
    } catch (error) {
      console.error(`[trialManager] Failed to process expired trial for ${sub.referenceId}:`, error)
    }
  }
  
  console.log(`[trialManager] Processed ${processed} expired trials`)
  
  return { processed }
}

/**
 * Handle grace period expiration for past_due subscriptions
 */
export async function processExpiredGracePeriods(): Promise<{ processed: number }> {
  const db = await useDB()
  const now = new Date()
  const gracePeriodDays = getGracePeriodDays()
  const gracePeriodCutoff = new Date(now)
  gracePeriodCutoff.setDate(gracePeriodCutoff.getDate() - gracePeriodDays)
  
  // Find all past_due subscriptions where period ended more than GRACE_PERIOD_DAYS ago
  const expiredGracePeriods = await db
    .select()
    .from(subscription)
    .where(
      and(
        eq(subscription.status, 'past_due'),
        isNotNull(subscription.periodEnd),
        lt(subscription.periodEnd, gracePeriodCutoff)
      )
    )
  
  let processed = 0
  
  for (const sub of expiredGracePeriods) {
    try {
      console.log(`[trialManager] Grace period expired for org ${sub.referenceId}, downgrading to free plan`)
      
      await assignPlanToUser(sub.referenceId, 'free', {
        status: 'active'
      })
      
      processed++
    } catch (error) {
      console.error(`[trialManager] Failed to process expired grace period for ${sub.referenceId}:`, error)
    }
  }
  
  console.log(`[trialManager] Processed ${processed} expired grace periods`)
  
  return { processed }
}

/**
 * Check if subscription should have access (handles various statuses)
 */
export function hasActiveAccess(status: string, periodEnd: Date | null, trialEnd: Date | null): boolean {
  const now = new Date()
  
  switch (status) {
    case 'active':
      return true
      
    case 'trialing':
      // Active if trial hasn't ended
      return trialEnd ? new Date(trialEnd) > now : true
      
    case 'past_due':
      // Active during grace period
      if (periodEnd) {
        const gracePeriodEnd = new Date(periodEnd)
        gracePeriodEnd.setDate(gracePeriodEnd.getDate() + getGracePeriodDays())
        return gracePeriodEnd > now
      }
      return true // Allow access if no period end set
      
    case 'canceled':
      // Active until period end
      return periodEnd ? new Date(periodEnd) > now : false
      
    case 'incomplete':
    case 'incomplete_expired':
      return false
      
    default:
      return false
  }
}
