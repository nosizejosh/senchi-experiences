/**
 * Composable for checking organization's plan features and limits
 * 
 * This composable provides reactive access to the current organization's
 * subscription plan and its features/limits.
 * 
 * Usage:
 * ```typescript
 * const { hasFeature, withinLimit, planName, isActive } = usePlanFeatures()
 * 
 * // Check if org has a feature
 * if (hasFeature('apiAccess')) { ... }
 * 
 * // Check if within limit
 * if (withinLimit('maxProjects', currentProjectCount)) { ... }
 * ```
 */

import { computed, ref, watch } from 'vue'
import { useAuth } from '#layers/auth/app/composables/useAuth'

// Plan feature types (mirrors server-side plans.ts)
export interface PlanFeatures {
  maxProjects?: number
  maxUsers?: number
  maxStorage?: number // in MB
  apiAccess?: boolean
  prioritySupport?: boolean
  customDomain?: boolean
  advancedAnalytics?: boolean
  [key: string]: unknown
}

export interface PlanInfo {
  name: string
  displayName: string
  features: PlanFeatures
  status: 'active' | 'trialing' | 'canceled' | 'incomplete' | 'free'
  trialEndsAt?: Date
  periodEnd?: Date
}

// Default free plan features (fallback)
const FREE_PLAN_FEATURES: PlanFeatures = {
  maxProjects: 3,
  maxUsers: 1,
  maxStorage: 100,
  apiAccess: false,
  prioritySupport: false,
  customDomain: false,
  advancedAnalytics: false
}

export function usePlanFeatures() {
  const { client, loggedIn } = useAuth()
  
  // Get active organization using Better Auth's hook
  // Returns a ref with { data, error, isPending }
  const activeOrgQuery = client.useActiveOrganization()
  
  // Reactive plan info
  const planInfo = ref<PlanInfo | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)

  /**
   * Fetch plan info for the current organization
   */
  async function fetchPlanInfo() {
    const orgId = activeOrgQuery.value?.data?.id
    
    if (!loggedIn.value || !orgId) {
      planInfo.value = null
      return
    }

    loading.value = true
    error.value = null

    try {
      const response = await $fetch<{
        subscription: {
          plan: string
          status: string
          trialEnd?: string
          periodEnd?: string
        } | null
        plan: {
          name: string
          displayName: string
          features: PlanFeatures
        } | null
      }>(`/api/billing/plan?orgId=${orgId}`)

      if (response.subscription && response.plan) {
        planInfo.value = {
          name: response.plan.name,
          displayName: response.plan.displayName,
          features: response.plan.features,
          status: response.subscription.status as PlanInfo['status'],
          trialEndsAt: response.subscription.trialEnd 
            ? new Date(response.subscription.trialEnd) 
            : undefined,
          periodEnd: response.subscription.periodEnd 
            ? new Date(response.subscription.periodEnd) 
            : undefined
        }
      } else {
        // No subscription = free plan
        planInfo.value = {
          name: 'free',
          displayName: 'Free Plan',
          features: FREE_PLAN_FEATURES,
          status: 'free'
        }
      }
    } catch (err) {
      console.error('Failed to fetch plan info:', err)
      error.value = err instanceof Error ? err.message : 'Failed to fetch plan'
      // Fallback to free plan on error
      planInfo.value = {
        name: 'free',
        displayName: 'Free Plan',
        features: FREE_PLAN_FEATURES,
        status: 'free'
      }
    } finally {
      loading.value = false
    }
  }

  // Refetch when organization changes
  watch(
    () => activeOrgQuery.value?.data?.id,
    () => {
      fetchPlanInfo()
    },
    { immediate: true }
  )

  /**
   * Check if current plan has a boolean feature enabled
   */
  function hasFeature(feature: keyof PlanFeatures): boolean {
    if (!planInfo.value || !isActive.value) return false
    return planInfo.value.features[feature] === true
  }

  /**
   * Check if current usage is within plan limit
   * Returns true if unlimited (-1) or within limit
   */
  function withinLimit(limitKey: keyof PlanFeatures, currentUsage: number): boolean {
    if (!planInfo.value || !isActive.value) return false
    
    const limit = planInfo.value.features[limitKey]
    if (typeof limit !== 'number') return true // Not a numeric limit
    if (limit === -1) return true // Unlimited
    
    return currentUsage < limit
  }

  /**
   * Get remaining quota for a limit
   * Returns 'unlimited' for -1, or the remaining count
   */
  function remainingQuota(limitKey: keyof PlanFeatures, currentUsage: number): number | 'unlimited' {
    if (!planInfo.value) return 0
    
    const limit = planInfo.value.features[limitKey]
    if (typeof limit !== 'number') return 'unlimited'
    if (limit === -1) return 'unlimited'
    
    return Math.max(0, limit - currentUsage)
  }

  /**
   * Get the limit value for a feature
   */
  function getLimit(limitKey: keyof PlanFeatures): number | 'unlimited' | undefined {
    if (!planInfo.value) return undefined
    
    const limit = planInfo.value.features[limitKey]
    if (typeof limit !== 'number') return undefined
    if (limit === -1) return 'unlimited'
    
    return limit
  }

  // Computed properties
  const planName = computed(() => planInfo.value?.name || 'free')
  const displayName = computed(() => planInfo.value?.displayName || 'Free Plan')
  const features = computed(() => planInfo.value?.features || FREE_PLAN_FEATURES)
  
  const isActive = computed(() => {
    const status = planInfo.value?.status
    return status === 'active' || status === 'trialing' || status === 'free'
  })

  const isTrialing = computed(() => planInfo.value?.status === 'trialing')
  
  const isFree = computed(() => planInfo.value?.name === 'free' || planInfo.value?.status === 'free')
  
  const isPaid = computed(() => {
    return isActive.value && !isFree.value
  })

  const trialDaysLeft = computed(() => {
    if (!isTrialing.value || !planInfo.value?.trialEndsAt) return 0
    
    const now = new Date()
    const trialEnd = planInfo.value.trialEndsAt
    const diff = trialEnd.getTime() - now.getTime()
    
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)))
  })

  const daysUntilRenewal = computed(() => {
    if (!planInfo.value?.periodEnd) return null
    
    const now = new Date()
    const periodEnd = planInfo.value.periodEnd
    const diff = periodEnd.getTime() - now.getTime()
    
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)))
  })

  return {
    // State
    planInfo,
    loading,
    error,
    
    // Computed
    planName,
    displayName,
    features,
    isActive,
    isTrialing,
    isFree,
    isPaid,
    trialDaysLeft,
    daysUntilRenewal,
    
    // Methods
    hasFeature,
    withinLimit,
    remainingQuota,
    getLimit,
    fetchPlanInfo
  }
}
