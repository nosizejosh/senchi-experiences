<script setup lang="ts">
import { computed } from 'vue'

interface TrialStatus {
  isTrialing: boolean
  trialEnd: string | null
  daysRemaining: number
  isExpired: boolean
  isInGracePeriod: boolean
  gracePeriodEnd: string | null
}

const props = defineProps<{
  trialStatus: TrialStatus | null
}>()

const emit = defineEmits<{
  upgrade: []
}>()

const showBanner = computed(() => {
  if (!props.trialStatus) return false
  return props.trialStatus.isTrialing || props.trialStatus.isInGracePeriod
})

const bannerType = computed(() => {
  if (!props.trialStatus) return 'info'
  
  if (props.trialStatus.isInGracePeriod) return 'warning'
  if (props.trialStatus.isExpired) return 'error'
  if (props.trialStatus.daysRemaining <= 3) return 'warning'
  return 'info'
})

const bannerColor = computed(() => {
  switch (bannerType.value) {
    case 'error': return 'error'
    case 'warning': return 'warning'
    default: return 'primary'
  }
})

const message = computed(() => {
  if (!props.trialStatus) return ''
  
  if (props.trialStatus.isInGracePeriod) {
    return 'Your payment failed. Please update your payment method to continue using premium features.'
  }
  
  if (props.trialStatus.isExpired) {
    return 'Your trial has expired. Upgrade now to keep your premium features.'
  }
  
  const days = props.trialStatus.daysRemaining
  if (days === 0) {
    return 'Your trial ends today! Upgrade now to keep your premium features.'
  }
  if (days === 1) {
    return 'Your trial ends tomorrow. Upgrade now to keep your premium features.'
  }
  if (days <= 3) {
    return `Your trial ends in ${days} days. Upgrade now to keep your premium features.`
  }
  
  return `You have ${days} days left in your trial.`
})

const icon = computed(() => {
  switch (bannerType.value) {
    case 'error': return 'i-lucide-alert-circle'
    case 'warning': return 'i-lucide-alert-triangle'
    default: return 'i-lucide-clock'
  }
})
</script>

<template>
  <div
    v-if="showBanner"
    class="px-4 py-3 flex items-center justify-between gap-4"
    :class="{
      'bg-primary-50 dark:bg-primary-900/20 border-b border-primary-200 dark:border-primary-800': bannerType === 'info',
      'bg-amber-50 dark:bg-amber-900/20 border-b border-amber-200 dark:border-amber-800': bannerType === 'warning',
      'bg-red-50 dark:bg-red-900/20 border-b border-red-200 dark:border-red-800': bannerType === 'error'
    }"
  >
    <div class="flex items-center gap-3">
      <UIcon
        :name="icon"
        class="h-5 w-5 flex-shrink-0"
        :class="{
          'text-primary-600 dark:text-primary-400': bannerType === 'info',
          'text-amber-600 dark:text-amber-400': bannerType === 'warning',
          'text-red-600 dark:text-red-400': bannerType === 'error'
        }"
      />
      <span
        class="text-sm font-medium"
        :class="{
          'text-primary-800 dark:text-primary-200': bannerType === 'info',
          'text-amber-800 dark:text-amber-200': bannerType === 'warning',
          'text-red-800 dark:text-red-200': bannerType === 'error'
        }"
      >
        {{ message }}
      </span>
    </div>
    
    <UButton
      size="sm"
      :color="bannerColor"
      variant="solid"
      @click="emit('upgrade')"
    >
      {{ trialStatus?.isInGracePeriod ? 'Update Payment' : 'Upgrade Now' }}
    </UButton>
  </div>
</template>
