<script setup lang="ts">
const route = useRoute()
const tenantSlug = route.params.tenant_slug
const localePath = useLocalePath()

// Fetch usage data from API
const { data: usageData, pending } = await useFetch('/api/billing/usage', {
  key: 'dashboard-usage'
})

// Fetch trial status
const { data: trialData } = await useFetch('/api/billing/trial-status', {
  key: 'dashboard-trial'
})

const usage = computed(() => usageData.value?.usage)
const warnings = computed(() => usageData.value?.warnings)

// Calculate percentage for progress bars
function getPercentage(current: number, max: number): number {
  if (max === -1) return 0 // Unlimited
  return Math.min(Math.round((current / max) * 100), 100)
}

// Get color based on usage percentage
function getColor(percentage: number): 'success' | 'warning' | 'error' {
  if (percentage >= 90) return 'error'
  if (percentage >= 75) return 'warning'
  return 'success'
}

const usageItems = computed(() => {
  if (!usage.value) return []
  
  return [
    {
      title: 'Projects',
      icon: 'i-lucide-folder',
      current: usage.value.projects.current,
      max: usage.value.projects.max,
      maxDisplay: usage.value.projects.maxDisplay,
      percentage: getPercentage(usage.value.projects.current, usage.value.projects.max)
    },
    {
      title: 'Team Members',
      icon: 'i-lucide-users',
      current: usage.value.members.current,
      max: usage.value.members.max,
      maxDisplay: usage.value.members.maxDisplay,
      percentage: getPercentage(usage.value.members.current, usage.value.members.max)
    },
    {
      title: 'Storage',
      icon: 'i-lucide-hard-drive',
      current: usage.value.storage.current,
      max: usage.value.storage.max,
      currentDisplay: usage.value.storage.currentDisplay,
      maxDisplay: usage.value.storage.maxDisplay,
      percentage: getPercentage(usage.value.storage.current, usage.value.storage.max)
    }
  ]
})
</script>

<template>
  <div class="space-y-4">
    <!-- Trial Banner -->
    <div 
      v-if="trialData?.isTrialing" 
      class="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg p-4"
    >
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-3">
          <UIcon name="i-lucide-clock" class="h-5 w-5 text-amber-600" />
          <div>
            <p class="font-medium text-amber-800 dark:text-amber-200">
              Trial ends in {{ trialData.daysRemaining }} days
            </p>
            <p class="text-sm text-amber-600 dark:text-amber-400">
              Upgrade now to keep access to all features
            </p>
          </div>
        </div>
        <UButton 
          :to="localePath('/upgrade')" 
          color="warning" 
          size="sm"
        >
          Upgrade Now
        </UButton>
      </div>
    </div>

    <!-- Past Due Banner -->
    <div 
      v-if="trialData?.status === 'past_due'" 
      class="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4"
    >
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-3">
          <UIcon name="i-lucide-alert-triangle" class="h-5 w-5 text-red-600" />
          <div>
            <p class="font-medium text-red-800 dark:text-red-200">
              Payment past due
            </p>
            <p class="text-sm text-red-600 dark:text-red-400">
              Please update your payment method to avoid service interruption
            </p>
          </div>
        </div>
        <UButton 
          :to="`/${tenantSlug}/settings/billing`" 
          color="error" 
          size="sm"
        >
          Update Payment
        </UButton>
      </div>
    </div>

    <!-- Approaching Limits Warning -->
    <div 
      v-if="warnings?.approaching?.length" 
      class="bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800 rounded-lg p-4"
    >
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-3">
          <UIcon name="i-lucide-trending-up" class="h-5 w-5 text-orange-600" />
          <div>
            <p class="font-medium text-orange-800 dark:text-orange-200">
              Approaching limits
            </p>
            <p class="text-sm text-orange-600 dark:text-orange-400">
              {{ warnings.message }}
            </p>
          </div>
        </div>
        <UButton 
          :to="localePath('/upgrade')" 
          color="warning" 
          variant="outline"
          size="sm"
        >
          Upgrade
        </UButton>
      </div>
    </div>

    <!-- Usage Cards -->
    <UPageGrid v-if="!pending && usage" class="lg:grid-cols-3 gap-4">
      <UPageCard
        v-for="item in usageItems"
        :key="item.title"
        :icon="item.icon"
        :title="item.title"
        variant="subtle"
        :ui="{
          container: 'gap-y-3',
          wrapper: 'items-start',
          leading: 'p-2.5 rounded-full bg-primary/10 ring ring-inset ring-primary/25',
          title: 'font-normal text-muted text-xs uppercase'
        }"
      >
        <div class="space-y-2">
          <div class="flex items-baseline justify-between">
            <span class="text-2xl font-semibold text-highlighted">
              {{ item.currentDisplay || item.current }}
            </span>
            <span class="text-sm text-muted">
              / {{ item.maxDisplay }}
            </span>
          </div>
          <UProgress 
            v-if="item.max !== -1"
            :value="item.percentage" 
            :color="getColor(item.percentage)"
            size="sm"
          />
          <p v-else class="text-xs text-muted">Unlimited</p>
        </div>
      </UPageCard>
    </UPageGrid>

    <!-- Loading State -->
    <UPageGrid v-else-if="pending" class="lg:grid-cols-3 gap-4">
      <UPageCard
        v-for="i in 3"
        :key="i"
        variant="subtle"
        :ui="{
          container: 'gap-y-3'
        }"
      >
        <USkeleton class="h-4 w-20" />
        <USkeleton class="h-8 w-32" />
        <USkeleton class="h-2 w-full" />
      </UPageCard>
    </UPageGrid>
  </div>
</template>
