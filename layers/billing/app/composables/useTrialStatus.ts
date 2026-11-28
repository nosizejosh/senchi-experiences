/**
 * Composable for fetching and managing trial status
 */

import { ref, computed } from 'vue'
import type { Ref } from 'vue'

export interface TrialStatus {
  isTrialing: boolean
  trialStart: string | null
  trialEnd: string | null
  daysRemaining: number
  isExpired: boolean
  isInGracePeriod: boolean
  gracePeriodEnd: string | null
}

export function useTrialStatus() {
  const trialStatus: Ref<TrialStatus | null> = ref(null)
  const loading = ref(false)
  const error: Ref<string | null> = ref(null)

  const showTrialBanner = computed(() => {
    if (!trialStatus.value) return false
    return trialStatus.value.isTrialing || trialStatus.value.isInGracePeriod
  })

  const isUrgent = computed(() => {
    if (!trialStatus.value) return false
    return (
      trialStatus.value.isExpired ||
      trialStatus.value.isInGracePeriod ||
      trialStatus.value.daysRemaining <= 3
    )
  })

  async function fetchTrialStatus() {
    loading.value = true
    error.value = null

    try {
      const data = await $fetch<TrialStatus>('/api/billing/trial-status')
      trialStatus.value = data
    } catch (e: any) {
      error.value = e.message || 'Failed to fetch trial status'
      trialStatus.value = null
    } finally {
      loading.value = false
    }
  }

  return {
    trialStatus,
    loading,
    error,
    showTrialBanner,
    isUrgent,
    fetchTrialStatus
  }
}
