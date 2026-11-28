<template>
  <div class="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
    <div class="max-w-2xl w-full space-y-8 p-8">
      <!-- Header -->
      <div class="text-center">
        <div class="mb-6">
          <UIcon name="i-heroicons-arrow-up-circle" class="h-16 w-16 text-primary mx-auto" />
        </div>
        <h1 class="text-3xl font-bold text-gray-900 dark:text-white mb-2">
          {{ isTrialing ? 'Your Trial is Ending' : 'Upgrade Your Plan' }}
        </h1>
        <p class="text-gray-600 dark:text-gray-400 mb-2">
          {{ isTrialing 
            ? `Your trial ends in ${trialDaysLeft} days. Upgrade to keep access.`
            : 'Unlock premium features for your organization.'
          }}
        </p>
        <p v-if="activeOrg" class="text-sm text-gray-500">
          Organization: <span class="font-medium">{{ activeOrg.name }}</span>
        </p>
      </div>

      <!-- Current Plan Info -->
      <div v-if="planName !== 'free'" class="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
        <div class="flex items-center gap-2">
          <UIcon name="i-heroicons-information-circle" class="h-5 w-5 text-blue-600" />
          <span class="text-blue-800 dark:text-blue-200">
            Current plan: <strong>{{ displayName }}</strong>
            <span v-if="isTrialing" class="ml-2 text-sm">(Trial - {{ trialDaysLeft }} days left)</span>
          </span>
        </div>
      </div>

      <!-- Plan Cards -->
      <div class="grid md:grid-cols-2 gap-4">
        <!-- Monthly Plan -->
        <div 
          :class="[
            'bg-white dark:bg-gray-800 p-6 rounded-lg border-2 cursor-pointer transition-all',
            selectedPlan === 'pro-monthly' 
              ? 'border-primary ring-2 ring-primary/20' 
              : 'border-gray-200 dark:border-gray-700 hover:border-primary/50'
          ]"
          @click="selectedPlan = 'pro-monthly'"
        >
          <div class="flex justify-between items-start mb-4">
            <div>
              <h3 class="text-lg font-semibold text-gray-900 dark:text-white">Pro Monthly</h3>
              <p class="text-sm text-gray-500">Billed monthly</p>
            </div>
            <div class="text-right">
              <div class="text-2xl font-bold text-gray-900 dark:text-white">$9</div>
              <div class="text-sm text-gray-500">/month</div>
            </div>
          </div>
          <ul class="space-y-2 text-sm text-gray-600 dark:text-gray-400">
            <li class="flex items-center gap-2">
              <UIcon name="i-heroicons-check" class="h-4 w-4 text-green-500" />
              50 projects
            </li>
            <li class="flex items-center gap-2">
              <UIcon name="i-heroicons-check" class="h-4 w-4 text-green-500" />
              5 team members
            </li>
            <li class="flex items-center gap-2">
              <UIcon name="i-heroicons-check" class="h-4 w-4 text-green-500" />
              API access
            </li>
            <li class="flex items-center gap-2">
              <UIcon name="i-heroicons-check" class="h-4 w-4 text-green-500" />
              Priority support
            </li>
          </ul>
        </div>

        <!-- Yearly Plan -->
        <div 
          :class="[
            'bg-white dark:bg-gray-800 p-6 rounded-lg border-2 cursor-pointer transition-all relative',
            selectedPlan === 'pro-yearly' 
              ? 'border-primary ring-2 ring-primary/20' 
              : 'border-gray-200 dark:border-gray-700 hover:border-primary/50'
          ]"
          @click="selectedPlan = 'pro-yearly'"
        >
          <div class="absolute -top-3 right-4 bg-green-500 text-white text-xs font-bold px-2 py-1 rounded">
            SAVE 20%
          </div>
          <div class="flex justify-between items-start mb-4">
            <div>
              <h3 class="text-lg font-semibold text-gray-900 dark:text-white">Pro Yearly</h3>
              <p class="text-sm text-gray-500">Billed annually</p>
            </div>
            <div class="text-right">
              <div class="text-2xl font-bold text-gray-900 dark:text-white">$86</div>
              <div class="text-sm text-gray-500">/year</div>
            </div>
          </div>
          <ul class="space-y-2 text-sm text-gray-600 dark:text-gray-400">
            <li class="flex items-center gap-2">
              <UIcon name="i-heroicons-check" class="h-4 w-4 text-green-500" />
              Everything in Monthly
            </li>
            <li class="flex items-center gap-2">
              <UIcon name="i-heroicons-check" class="h-4 w-4 text-green-500" />
              2 months free
            </li>
            <li class="flex items-center gap-2">
              <UIcon name="i-heroicons-check" class="h-4 w-4 text-green-500" />
              Annual billing discount
            </li>
          </ul>
        </div>
      </div>

      <!-- Action Buttons -->
      <div class="space-y-3">
        <UButton 
          @click="handleUpgrade"
          :loading="loading"
          :disabled="!selectedPlan || !activeOrg"
          block
          size="lg"
          color="primary"
        >
          {{ loading ? 'Processing...' : `Upgrade to ${selectedPlan === 'pro-yearly' ? 'Yearly' : 'Monthly'}` }}
        </UButton>
        
        <div class="flex gap-3">
          <UButton 
            @click="goBack"
            variant="outline"
            color="neutral"
            class="flex-1"
          >
            Go Back
          </UButton>
          <UButton 
            @click="handleSignOut"
            variant="ghost"
            color="neutral"
            class="flex-1"
          >
            Sign Out
          </UButton>
        </div>
      </div>

      <!-- Help Text -->
      <div class="text-center text-sm text-gray-500">
        <p>Questions? <a href="mailto:support@example.com" class="text-primary hover:underline">Contact support</a></p>
        <p class="mt-1">14-day free trial included with all plans</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { useAuth } from '../../composables/useAuth'

const auth = useAuth()
const router = useRouter()
const runtimeConfig = useRuntimeConfig()

// Get active organization - try active org first, fallback to first org in list
const activeOrgQuery = auth.client.useActiveOrganization()

// Fetch org list via useFetch for proper SSR hydration
const { data: orgListResponse } = await useFetch('/api/auth/organization/list', {
  key: 'upgrade-org-list'
})

const activeOrg = computed(() => {
  // First try the active organization
  if (activeOrgQuery.value?.data) {
    return activeOrgQuery.value.data
  }
  // Fallback to first organization in list - Better Auth returns { data: [...] }
  const response = orgListResponse.value as { data?: any[] } | any[] | null
  const orgs = Array.isArray(response) ? response : response?.data
  if (orgs && orgs.length > 0) {
    return orgs[0]
  }
  return null
})

// Fetch plan info from API
const { data: planData } = await useFetch('/api/billing/plan', {
  query: computed(() => ({ orgId: activeOrg.value?.id })),
  watch: [activeOrg],
  key: 'upgrade-plan-data'
})

// Plan info computed from API response
const planName = computed(() => planData.value?.plan?.name || 'free')
const displayName = computed(() => planData.value?.plan?.displayName || 'Free Plan')
const isTrialing = computed(() => planData.value?.subscription?.status === 'trialing')
const trialDaysLeft = computed(() => {
  if (!isTrialing.value || !planData.value?.subscription?.trialEnd) return 0
  const trialEnd = new Date(planData.value.subscription.trialEnd)
  const now = new Date()
  return Math.max(0, Math.ceil((trialEnd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)))
})

const loading = ref(false)
const selectedPlan = ref<'pro-monthly' | 'pro-yearly'>('pro-monthly')

const handleUpgrade = async () => {
  if (!activeOrg.value?.id) {
    console.error('No active organization')
    return
  }

  loading.value = true
  try {
    const paymentProvider = runtimeConfig.public.defaultPaymentProvider

    if (paymentProvider === 'polar') {
      // Use Polar checkout with org as referenceId
      await auth.client.checkout({
        slug: selectedPlan.value,
        referenceId: activeOrg.value.id
      })
    } else {
      // Use Stripe subscription upgrade with org as referenceId
      await auth.subscription.upgrade({
        plan: selectedPlan.value,
        referenceId: activeOrg.value.id,
        successUrl: `/${activeOrg.value.slug}/settings/billing?success=true`,
        cancelUrl: '/upgrade'
      })
    }
  } catch (error) {
    console.error('Upgrade failed:', error)
  } finally {
    loading.value = false
  }
}

const goBack = () => {
  if (activeOrg.value?.slug) {
    router.push(`/${activeOrg.value.slug}`)
  } else {
    router.back()
  }
}

const handleSignOut = async () => {
  try {
    await auth.signOut()
    await navigateTo('/signin')
  } catch (error) {
    console.error('Sign out failed:', error)
    await navigateTo('/signin')
  }
}

definePageMeta({
  title: 'Upgrade Your Plan',
  description: 'Upgrade your subscription to access premium features'
})
</script>