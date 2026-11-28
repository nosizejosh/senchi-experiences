<script setup lang="ts">
import { computed, ref } from 'vue'

const route = useRoute()
const runtimeConfig = useRuntimeConfig()

// Get org from route param and fetch org list
const tenantSlug = computed(() => route.params.tenant_slug as string)
const { data: orgListResponse } = await useFetch('/api/auth/organization/list', {
  key: 'billing-org-list'
})

// Find active org by slug - Better Auth returns { data: [...] } structure
const activeOrg = computed(() => {
  const response = orgListResponse.value as { data?: any[] } | any[] | null
  const orgs = Array.isArray(response) ? response : response?.data
  if (orgs && tenantSlug.value) {
    return orgs.find((o: any) => o.slug === tenantSlug.value) || orgs[0]
  }
  return orgs?.[0] || null
})

// Fetch plan info from API
const { data: planData } = await useFetch('/api/billing/plan', {
  query: computed(() => ({ orgId: activeOrg.value?.id })),
  watch: [activeOrg],
  key: 'billing-plan-data'
})

// Plan info computed from API response
const planName = computed(() => planData.value?.plan?.name || 'free')
const displayName = computed(() => planData.value?.plan?.displayName || 'Free Plan')
const planStatus = computed(() => planData.value?.subscription?.status || 'active')
const periodEnd = computed(() => {
  if (!planData.value?.subscription?.periodEnd) return null
  return new Date(planData.value.subscription.periodEnd)
})
const isTrialing = computed(() => planStatus.value === 'trialing')
const trialEnd = computed(() => {
  if (!planData.value?.subscription?.trialEnd) return null
  return new Date(planData.value.subscription.trialEnd)
})
const trialDaysLeft = computed(() => {
  if (!isTrialing.value || !trialEnd.value) return 0
  const now = new Date()
  return Math.max(0, Math.ceil((trialEnd.value.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)))
})

// Plan features
const features = computed(() => planData.value?.plan?.features || {})

// Loading states
const portalLoading = ref(false)

// Open customer portal via API
const openPortal = async () => {
  portalLoading.value = true
  try {
    const response = await $fetch<{ url: string; redirect?: boolean }>('/api/auth/customer/portal')
    if (response?.url) {
      await navigateTo(response.url, { external: true })
    }
  } catch (error) {
    console.error('Failed to open portal:', error)
  } finally {
    portalLoading.value = false
  }
}

// Format date
const formatDate = (date: Date | string | null) => {
  if (!date) return 'N/A'
  const d = typeof date === 'string' ? new Date(date) : date
  return d.toLocaleDateString('en-US', { 
    year: 'numeric', 
    month: 'long', 
    day: 'numeric' 
  })
}

// Status badge color
const statusColor = computed(() => {
  switch (planStatus.value) {
    case 'active': return 'success'
    case 'trialing': return 'info'
    case 'canceled': return 'error'
    case 'incomplete': return 'warning'
    default: return 'neutral'
  }
})
</script>

<template>
  <div class="space-y-6">
    <!-- Current Plan Card -->
    <div class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
      <div class="flex items-start justify-between mb-4">
        <div>
          <h2 class="text-lg font-semibold text-gray-900 dark:text-white">Current Plan</h2>
          <p class="text-sm text-gray-500">Manage your subscription and billing</p>
        </div>
        <UBadge :color="statusColor" variant="subtle" size="sm">
          {{ planStatus }}
        </UBadge>
      </div>

      <div class="flex items-center gap-4 mb-6">
        <div class="flex-1">
          <div class="text-2xl font-bold text-gray-900 dark:text-white">{{ displayName }}</div>
          <div v-if="isTrialing" class="text-sm text-blue-600 dark:text-blue-400 mt-1">
            Trial ends in {{ trialDaysLeft }} days ({{ formatDate(trialEnd) }})
          </div>
          <div v-else-if="periodEnd" class="text-sm text-gray-500 mt-1">
            Next billing: {{ formatDate(periodEnd) }}
          </div>
          <div v-else-if="planName !== 'free'" class="text-sm text-gray-500 mt-1">
            Lifetime access
          </div>
        </div>
      </div>

      <!-- Plan Features -->
      <div v-if="planName !== 'free'" class="border-t border-gray-200 dark:border-gray-700 pt-4 mb-6">
        <h3 class="text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">Plan Features</h3>
        <div class="grid grid-cols-2 md:grid-cols-3 gap-3 text-sm">
          <div v-if="features.maxProjects" class="flex items-center gap-2">
            <UIcon name="i-lucide-check" class="h-4 w-4 text-green-500" />
            <span>{{ features.maxProjects === -1 ? 'Unlimited' : features.maxProjects }} projects</span>
          </div>
          <div v-if="features.maxUsers" class="flex items-center gap-2">
            <UIcon name="i-lucide-check" class="h-4 w-4 text-green-500" />
            <span>{{ features.maxUsers === -1 ? 'Unlimited' : features.maxUsers }} team members</span>
          </div>
          <div v-if="features.maxStorage" class="flex items-center gap-2">
            <UIcon name="i-lucide-check" class="h-4 w-4 text-green-500" />
            <span>{{ features.maxStorage }}GB storage</span>
          </div>
          <div v-if="features.apiAccess" class="flex items-center gap-2">
            <UIcon name="i-lucide-check" class="h-4 w-4 text-green-500" />
            <span>API access</span>
          </div>
          <div v-if="features.prioritySupport" class="flex items-center gap-2">
            <UIcon name="i-lucide-check" class="h-4 w-4 text-green-500" />
            <span>Priority support</span>
          </div>
          <div v-if="features.customDomain" class="flex items-center gap-2">
            <UIcon name="i-lucide-check" class="h-4 w-4 text-green-500" />
            <span>Custom domain</span>
          </div>
          <div v-if="features.advancedAnalytics" class="flex items-center gap-2">
            <UIcon name="i-lucide-check" class="h-4 w-4 text-green-500" />
            <span>Advanced analytics</span>
          </div>
        </div>
      </div>

      <!-- Actions -->
      <div class="flex flex-wrap gap-3">
        <UButton 
          v-if="planName === 'free'"
          to="/upgrade"
          color="primary"
        >
          <UIcon name="i-lucide-rocket" class="h-4 w-4 mr-1" />
          Upgrade Plan
        </UButton>
        <UButton 
          v-else
          @click="openPortal"
          :loading="portalLoading"
          variant="outline"
        >
          <UIcon name="i-lucide-settings" class="h-4 w-4 mr-1" />
          Manage Subscription
        </UButton>
        <UButton 
          v-if="planName !== 'free'"
          to="/upgrade"
          variant="ghost"
          color="neutral"
        >
          Change Plan
        </UButton>
      </div>
    </div>

    <!-- Free Plan Upgrade CTA -->
    <div v-if="planName === 'free'" class="bg-gradient-to-r from-primary/10 to-primary/5 rounded-lg border border-primary/20 p-6">
      <div class="flex items-start gap-4">
        <div class="p-3 bg-primary/10 rounded-lg">
          <UIcon name="i-lucide-rocket" class="h-6 w-6 text-primary" />
        </div>
        <div class="flex-1">
          <h3 class="text-lg font-semibold text-gray-900 dark:text-white mb-1">
            Unlock More Features
          </h3>
          <p class="text-sm text-gray-600 dark:text-gray-400 mb-4">
            Upgrade to Pro for unlimited projects, team collaboration, API access, and priority support.
          </p>
          <UButton to="/upgrade" color="primary">
            View Plans
          </UButton>
        </div>
      </div>
    </div>

    <!-- Organization Info -->
    <div v-if="activeOrg" class="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-4">
      <div class="flex items-center gap-3">
        <UIcon name="i-lucide-building-2" class="h-5 w-5 text-gray-400" />
        <div>
          <div class="text-sm font-medium text-gray-900 dark:text-white">{{ activeOrg.name }}</div>
          <div class="text-xs text-gray-500">Organization billing • {{ activeOrg.slug }}</div>
        </div>
      </div>
    </div>

    <!-- Payment Provider Info -->
    <div class="text-xs text-gray-400 text-center">
      Payments processed securely by {{ runtimeConfig.public.defaultPaymentProvider === 'polar' ? 'Polar' : 'Stripe' }}
    </div>
  </div>
</template>
