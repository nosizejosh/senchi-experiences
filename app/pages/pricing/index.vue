<i18n src="./i18n.json"></i18n>

<script setup lang="ts">
import { ref, computed } from 'vue'

definePageMeta({
  layout: false
})

const { t } = useI18n()
const localePath = useLocalePath()

// Fetch plans from API
const { data: plansData } = await useFetch('/api/billing/plans')

const billingCycle = ref<'monthly' | 'yearly'>('monthly')

// Calculate yearly discount dynamically from plan prices
const yearlyDiscount = computed(() => {
  const apiPlans = plansData.value?.data || []
  const proMonthly = apiPlans.find((p: any) => p.name === 'pro-monthly')
  const proYearly = apiPlans.find((p: any) => p.name === 'pro-yearly')
  
  if (!proMonthly?.price || !proYearly?.price) return 20 // Default fallback
  
  const monthlyAnnualized = proMonthly.price * 12
  const yearlyPrice = proYearly.price
  return Math.round((1 - yearlyPrice / monthlyAnnualized) * 100)
})

// Transform API plans into display format
const plans = computed(() => {
  const apiPlans = plansData.value?.data || []
  
  // Get free plan
  const freePlan = apiPlans.find((p: any) => p.name === 'free')
  // Get pro plan based on billing cycle
  const proPlan = apiPlans.find((p: any) => 
    p.name === (billingCycle.value === 'monthly' ? 'pro-monthly' : 'pro-yearly')
  )
  const proMonthly = apiPlans.find((p: any) => p.name === 'pro-monthly')
  
  return [
    // Free Plan
    {
      title: freePlan?.displayName?.replace(' Plan', '') || t('pricing.free'),
      description: freePlan?.description || t('pricing.free'),
      price: t('pricing.free'),
      billingCycle: t('pricing.forever'),
      features: [
        `${freePlan?.features?.maxProjects || 3} ${t('pricing.features.projects')}`,
        `${freePlan?.features?.maxUsers || 1} ${t('pricing.features.teamMembers')}`,
        `${freePlan?.features?.maxStorage || 100} MB ${t('pricing.features.storage')}`,
        t('pricing.features.emailSupport'),
        t('pricing.features.dashboard')
      ],
      button: {
        label: t('pricing.cta.getStarted'),
        color: 'neutral' as const,
        variant: 'outline' as const,
        to: localePath('/signup?plan=free')
      }
    },
    // Pro Plan
    {
      title: 'Pro',
      description: proPlan?.description || '',
      price: formatPrice(proPlan?.price || 900, billingCycle.value),
      discount: billingCycle.value === 'yearly' ? formatPrice(proMonthly?.price || 900, 'monthly') : undefined,
      billingCycle: t('pricing.perMonth'),
      billingPeriod: billingCycle.value === 'yearly' ? t('pricing.billedAnnually') : t('pricing.billedMonthly'),
      badge: t('pricing.mostPopular'),
      highlight: true,
      features: [
        `${proPlan?.features?.maxProjects || 50} ${t('pricing.features.projects')}`,
        `${proPlan?.features?.maxUsers || 5} ${t('pricing.features.teamMembers')}`,
        `${formatStorage(proPlan?.features?.maxStorage || 10000)} ${t('pricing.features.storage')}`,
        t('pricing.features.prioritySupport'),
        t('pricing.features.apiAccess'),
        t('pricing.features.customDomain'),
        t('pricing.features.advancedAnalytics'),
        t('pricing.features.auditLog')
      ],
      button: {
        label: t('pricing.cta.startTrial'),
        to: localePath(`/signup?plan=pro-${billingCycle.value}`)
      }
    },
    // Enterprise Plan (static - not from API)
    {
      title: 'Enterprise',
      description: t('pricing.enterprise.description', 'For large organizations'),
      price: t('pricing.custom'),
      features: [
        `${t('pricing.features.unlimited')} ${t('pricing.features.projects')}`,
        `${t('pricing.features.unlimited')} ${t('pricing.features.teamMembers')}`,
        `${t('pricing.features.unlimited')} ${t('pricing.features.storage')}`,
        t('pricing.features.phoneSupport'),
        t('pricing.features.ssoIntegration'),
        t('pricing.features.customSecurityReview'),
        t('pricing.features.slaGuarantee'),
        t('pricing.features.whiteLabelBranding')
      ],
      button: {
        label: t('pricing.cta.contactSales'),
        color: 'neutral' as const,
        variant: 'outline' as const,
        to: 'mailto:sales@example.com'
      }
    }
  ]
})

// Pricing table tiers
const tiers = computed(() => [
  {
    id: 'free',
    title: 'Free',
    description: plansData.value?.data?.find((p: any) => p.name === 'free')?.description || '',
    price: t('pricing.free'),
    billingCycle: t('pricing.forever'),
    button: {
      label: t('pricing.cta.getStarted'),
      variant: 'outline' as const,
      color: 'neutral' as const,
      to: localePath('/signup?plan=free')
    }
  },
  {
    id: 'pro',
    title: 'Pro',
    description: plansData.value?.data?.find((p: any) => p.name === 'pro-monthly')?.description || '',
    price: formatPrice(
      plansData.value?.data?.find((p: any) => p.name === (billingCycle.value === 'monthly' ? 'pro-monthly' : 'pro-yearly'))?.price || 900,
      billingCycle.value
    ),
    discount: billingCycle.value === 'yearly' 
      ? formatPrice(plansData.value?.data?.find((p: any) => p.name === 'pro-monthly')?.price || 900, 'monthly')
      : undefined,
    billingCycle: t('pricing.perMonth'),
    billingPeriod: billingCycle.value === 'yearly' ? t('pricing.billedAnnually') : t('pricing.billedMonthly'),
    badge: t('pricing.mostPopular'),
    highlight: true,
    button: {
      label: t('pricing.cta.startTrial'),
      to: localePath(`/signup?plan=pro-${billingCycle.value}`)
    }
  },
  {
    id: 'enterprise',
    title: 'Enterprise',
    description: t('pricing.enterprise.description', 'For large organizations'),
    price: t('pricing.custom'),
    button: {
      label: t('pricing.cta.contactSales'),
      color: 'neutral' as const,
      variant: 'outline' as const,
      to: 'mailto:sales@example.com'
    }
  }
])

// Feature comparison sections - built from plan features
const sections = computed(() => {
  const freePlan = plansData.value?.data?.find((p: any) => p.name === 'free')
  const proPlan = plansData.value?.data?.find((p: any) => p.name === 'pro-monthly')
  
  return [
    {
      title: t('pricing.sections.usageLimits'),
      features: [
        { 
          title: t('pricing.features.projects'), 
          tiers: { 
            free: String(freePlan?.features?.maxProjects || 3), 
            pro: String(proPlan?.features?.maxProjects || 50), 
            enterprise: t('pricing.features.unlimited') 
          } 
        },
        { 
          title: t('pricing.features.teamMembers'), 
          tiers: { 
            free: String(freePlan?.features?.maxUsers || 1), 
            pro: String(proPlan?.features?.maxUsers || 5), 
            enterprise: t('pricing.features.unlimited') 
          } 
        },
        { 
          title: t('pricing.features.storage'), 
          tiers: { 
            free: `${freePlan?.features?.maxStorage || 100} MB`, 
            pro: formatStorage(proPlan?.features?.maxStorage || 10000), 
            enterprise: t('pricing.features.unlimited') 
          } 
        },
        { 
          title: t('pricing.features.apiRequests'), 
          tiers: { 
            free: '1,000/mo', 
            pro: '100,000/mo', 
            enterprise: t('pricing.features.unlimited') 
          } 
        }
      ]
    },
    {
      title: t('pricing.sections.features'),
      features: [
        { title: t('pricing.features.dashboard'), tiers: { free: true, pro: true, enterprise: true } },
        { title: t('pricing.features.apiAccess'), tiers: { free: freePlan?.features?.apiAccess || false, pro: proPlan?.features?.apiAccess || true, enterprise: true } },
        { title: t('pricing.features.customDomain'), tiers: { free: freePlan?.features?.customDomain || false, pro: proPlan?.features?.customDomain || true, enterprise: true } },
        { title: t('pricing.features.advancedAnalytics'), tiers: { free: freePlan?.features?.advancedAnalytics || false, pro: proPlan?.features?.advancedAnalytics || true, enterprise: true } },
        { title: t('pricing.features.auditLog'), tiers: { free: false, pro: true, enterprise: true } },
        { title: t('pricing.features.whiteLabelBranding'), tiers: { free: false, pro: false, enterprise: true } }
      ]
    },
    {
      title: t('pricing.sections.security'),
      features: [
        { title: t('pricing.features.ssoIntegration'), tiers: { free: false, pro: false, enterprise: true } },
        { title: t('pricing.features.customSecurityReview'), tiers: { free: false, pro: false, enterprise: true } },
        { title: t('pricing.features.slaGuarantee'), tiers: { free: false, pro: false, enterprise: true } }
      ]
    },
    {
      title: t('pricing.sections.support'),
      features: [
        { title: t('pricing.features.emailSupport'), tiers: { free: true, pro: true, enterprise: true } },
        { title: t('pricing.features.prioritySupport'), tiers: { free: freePlan?.features?.prioritySupport || false, pro: proPlan?.features?.prioritySupport || true, enterprise: true } },
        { title: t('pricing.features.dedicatedAccountManager'), tiers: { free: false, pro: false, enterprise: true } },
        { title: t('pricing.features.phoneSupport'), tiers: { free: false, pro: false, enterprise: true } }
      ]
    }
  ]
})

// FAQ items
const faqs = computed(() => [
  { label: t('pricing.faqs.trial.question'), content: t('pricing.faqs.trial.answer') },
  { label: t('pricing.faqs.trialEnd.question'), content: t('pricing.faqs.trialEnd.answer') },
  { label: t('pricing.faqs.changePlans.question'), content: t('pricing.faqs.changePlans.answer') },
  { label: t('pricing.faqs.payment.question'), content: t('pricing.faqs.payment.answer') },
  { label: t('pricing.faqs.discount.question'), content: t('pricing.faqs.discount.answer') },
  { label: t('pricing.faqs.refund.question'), content: t('pricing.faqs.refund.answer') },
  { label: t('pricing.faqs.specialPricing.question'), content: t('pricing.faqs.specialPricing.answer') },
  { label: t('pricing.faqs.cancel.question'), content: t('pricing.faqs.cancel.answer') }
])

// Helper functions
function formatPrice(cents: number, cycle: 'monthly' | 'yearly'): string {
  if (cycle === 'yearly') {
    // Show monthly equivalent for yearly plans
    return `$${(cents / 12 / 100).toFixed(2)}`
  }
  return `$${(cents / 100).toFixed(0)}`
}

function formatStorage(mb: number): string {
  if (mb >= 1000) {
    return `${(mb / 1000).toFixed(0)} GB`
  }
  return `${mb} MB`
}
</script>

<template>
  <div class="min-h-screen bg-gray-50 dark:bg-gray-900">
    <!-- Header -->
    <header class="border-b border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div class="flex justify-between items-center h-16">
          <NuxtLink :to="localePath('/')" class="text-xl font-bold text-gray-900 dark:text-white">
            {{ t('global.appName') }}
          </NuxtLink>
          <div class="flex items-center gap-4">
            <UButton :to="localePath('/signin')" variant="ghost" color="neutral">
              {{ t('pricing.cta.signIn') }}
            </UButton>
            <UButton :to="localePath('/signup')">
              {{ t('pricing.cta.getStarted') }}
            </UButton>
          </div>
        </div>
      </div>
    </header>

    <!-- Hero Section -->
    <section class="py-16 sm:py-24">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
        <h1 class="text-4xl sm:text-5xl font-bold text-gray-900 dark:text-white mb-4">
          {{ t('pricing.title') }}
        </h1>
        <p class="text-xl text-gray-600 dark:text-gray-400 max-w-2xl mx-auto mb-8">
          {{ t('pricing.subtitle') }}
        </p>

        <!-- Billing Toggle -->
        <div class="flex items-center justify-center gap-4 mb-12">
          <span 
            :class="[
              'text-sm font-medium transition-colors cursor-pointer',
              billingCycle === 'monthly' ? 'text-gray-900 dark:text-white' : 'text-gray-500 dark:text-gray-400'
            ]"
            @click="billingCycle = 'monthly'"
          >
            {{ t('pricing.monthly') }}
          </span>
          <USwitch
            :model-value="billingCycle === 'yearly'"
            @update:model-value="billingCycle = $event ? 'yearly' : 'monthly'"
          />
          <span 
            :class="[
              'text-sm font-medium transition-colors cursor-pointer',
              billingCycle === 'yearly' ? 'text-gray-900 dark:text-white' : 'text-gray-500 dark:text-gray-400'
            ]"
            @click="billingCycle = 'yearly'"
          >
            {{ t('pricing.yearly') }}
            <UBadge color="success" variant="subtle" size="xs" class="ml-1">
              {{ t('pricing.save', { percent: yearlyDiscount }) }}
            </UBadge>
          </span>
        </div>

        <!-- Pricing Plans -->
        <UPricingPlans :plans="plans" scale class="max-w-5xl mx-auto" />
      </div>
    </section>

    <!-- Feature Comparison Table -->
    <section class="py-16 bg-white dark:bg-gray-950">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div class="text-center mb-12">
          <h2 class="text-3xl font-bold text-gray-900 dark:text-white mb-4">
            {{ t('pricing.comparePlans') }}
          </h2>
          <p class="text-lg text-gray-600 dark:text-gray-400">
            {{ t('pricing.comparePlansSubtitle') }}
          </p>
        </div>

        <UPricingTable :tiers="tiers" :sections="sections" />
      </div>
    </section>

    <!-- FAQ Section -->
    <section class="py-16">
      <div class="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
        <div class="text-center mb-12">
          <h2 class="text-3xl font-bold text-gray-900 dark:text-white mb-4">
            {{ t('pricing.faq.title') }}
          </h2>
          <p class="text-lg text-gray-600 dark:text-gray-400">
            {{ t('pricing.faq.subtitle') }}
          </p>
        </div>

        <UAccordion :items="faqs" />
      </div>
    </section>

    <!-- CTA Section -->
    <section class="py-16 bg-primary-600 dark:bg-primary-700">
      <div class="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
        <h2 class="text-3xl font-bold text-white mb-4">
          {{ t('pricing.ctaSection.title') }}
        </h2>
        <p class="text-xl text-primary-100 mb-8">
          {{ t('pricing.ctaSection.subtitle') }}
        </p>
        <div class="flex flex-col sm:flex-row gap-4 justify-center">
          <UButton 
            :to="localePath('/signup?plan=pro-monthly')" 
            size="xl" 
            color="neutral"
            variant="solid"
            class="bg-white text-primary-600 hover:bg-gray-100"
          >
            {{ t('pricing.cta.startTrial') }}
          </UButton>
          <UButton 
            to="mailto:sales@example.com" 
            size="xl" 
            variant="outline"
            class="border-white text-white hover:bg-primary-500"
          >
            {{ t('pricing.cta.contactSales') }}
          </UButton>
        </div>
      </div>
    </section>

    <!-- Footer -->
    <footer class="py-8 border-t border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div class="flex flex-col sm:flex-row justify-between items-center gap-4">
          <p class="text-sm text-gray-500 dark:text-gray-400">
            {{ t('pricing.footer.copyright', { year: new Date().getFullYear(), appName: t('global.appName') }) }}
          </p>
          <div class="flex gap-6">
            <NuxtLink to="#" class="text-sm text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white">
              {{ t('pricing.footer.privacy') }}
            </NuxtLink>
            <NuxtLink to="#" class="text-sm text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white">
              {{ t('pricing.footer.terms') }}
            </NuxtLink>
          </div>
        </div>
      </div>
    </footer>
  </div>
</template>
