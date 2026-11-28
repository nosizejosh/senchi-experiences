<script setup lang="ts">
import { computed } from 'vue'

const route = useRoute()

// Get org from route param and fetch org list
const tenantSlug = computed(() => route.params.tenant_slug as string)
const { data: orgListResponse } = await useFetch('/api/auth/organization/list', {
  key: 'billing-org-list'
})

// Find active org by slug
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

// Fetch real usage data from API
const { data: usageData, refresh: refreshUsage } = await useFetch('/api/billing/usage', {
  key: 'billing-usage-data'
})

// Plan info
const planName = computed(() => planData.value?.plan?.name || 'free')
const features = computed(() => planData.value?.plan?.features || {})

// Usage info from API
const usage = computed(() => usageData.value?.usage || null)
const warnings = computed(() => usageData.value?.warnings || null)

// Progress bar color based on percentage
const getProgressColor = (percentage: number) => {
  if (percentage >= 90) return 'bg-red-500'
  if (percentage >= 75) return 'bg-amber-500'
  return 'bg-primary'
}
</script>

<template>
  <div class="space-y-4">
    <!-- Limit Warning Banner -->
    <div v-if="warnings" class="p-4 bg-amber-50 dark:bg-amber-900/20 rounded-lg border border-amber-200 dark:border-amber-800">
      <div class="flex items-start gap-3">
        <UIcon name="i-lucide-alert-triangle" class="h-5 w-5 text-amber-500 mt-0.5 flex-shrink-0" />
        <div>
          <p class="text-sm font-medium text-amber-800 dark:text-amber-200">{{ warnings.message }}</p>
          <UButton to="/upgrade" size="sm" color="warning" variant="soft" class="mt-2">
            Upgrade Plan
          </UButton>
        </div>
      </div>
    </div>

    <!-- Resource Usage Card -->
    <div class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
      <h3 class="text-lg font-semibold text-gray-900 dark:text-white mb-4">Resource Usage</h3>
      
      <div class="space-y-6">
        <!-- Projects Usage -->
        <div>
          <div class="flex items-center justify-between mb-2">
            <span class="text-sm font-medium text-gray-700 dark:text-gray-300">Projects</span>
            <span class="text-sm text-gray-500">
              {{ usage?.projects?.current || 0 }} / {{ usage?.projects?.maxDisplay || features.maxProjects === -1 ? '∞' : features.maxProjects || 3 }}
            </span>
          </div>
          <div class="h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
            <div 
              :class="['h-full rounded-full transition-all', getProgressColor(usage?.projects?.percentage || 0)]" 
              :style="{ width: `${usage?.projects?.percentage || 0}%` }"
            ></div>
          </div>
        </div>

        <!-- Team Members Usage -->
        <div>
          <div class="flex items-center justify-between mb-2">
            <span class="text-sm font-medium text-gray-700 dark:text-gray-300">Team Members</span>
            <span class="text-sm text-gray-500">
              {{ usage?.members?.current || 1 }} / {{ usage?.members?.maxDisplay || features.maxUsers === -1 ? '∞' : features.maxUsers || 1 }}
            </span>
          </div>
          <div class="h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
            <div 
              :class="['h-full rounded-full transition-all', getProgressColor(usage?.members?.percentage || 0)]" 
              :style="{ width: `${usage?.members?.percentage || 0}%` }"
            ></div>
          </div>
        </div>

        <!-- Storage Usage -->
        <div>
          <div class="flex items-center justify-between mb-2">
            <span class="text-sm font-medium text-gray-700 dark:text-gray-300">Storage</span>
            <span class="text-sm text-gray-500">
              {{ usage?.storage?.currentDisplay || '0 B' }} / {{ usage?.storage?.maxDisplay || '100 MB' }}
            </span>
          </div>
          <div class="h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
            <div 
              :class="['h-full rounded-full transition-all', getProgressColor(usage?.storage?.percentage || 0)]" 
              :style="{ width: `${usage?.storage?.percentage || 0}%` }"
            ></div>
          </div>
        </div>
      </div>

      <div v-if="planName === 'free'" class="mt-6 p-4 bg-blue-50 dark:bg-blue-900/20 rounded-lg border border-blue-200 dark:border-blue-800">
        <div class="flex items-start gap-3">
          <UIcon name="i-lucide-info" class="h-5 w-5 text-blue-500 mt-0.5" />
          <div>
            <p class="text-sm font-medium text-blue-800 dark:text-blue-200">Limited resources on Free plan</p>
            <p class="text-sm text-blue-600 dark:text-blue-400 mt-1">
              Upgrade to Pro for unlimited projects and more storage.
            </p>
            <UButton to="/upgrade" size="sm" color="primary" variant="soft" class="mt-2">
              Upgrade Now
            </UButton>
          </div>
        </div>
      </div>
    </div>

    <!-- API Usage (if applicable) -->
    <div v-if="features.apiAccess" class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-6">
      <h3 class="text-lg font-semibold text-gray-900 dark:text-white mb-4">API Usage</h3>
      <div class="flex items-center justify-between mb-2">
        <span class="text-sm font-medium text-gray-700 dark:text-gray-300">API Requests (this month)</span>
        <span class="text-sm text-gray-500">0 / {{ features.apiRequestsPerMonth || '10,000' }}</span>
      </div>
      <div class="h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
        <div class="h-full bg-primary rounded-full" style="width: 0%"></div>
      </div>
      <p class="text-xs text-gray-500 mt-2">API usage tracking coming soon</p>
    </div>
  </div>
</template>
