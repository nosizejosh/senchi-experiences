<script setup lang="ts">
import { computed, ref } from 'vue'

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

// Fetch invoices/orders from Polar
const { data: ordersData } = await useFetch('/api/billing/orders', {
  query: computed(() => ({ 
    referenceId: activeOrg.value?.id,
    limit: 20
  })),
  watch: [activeOrg],
  key: 'billing-orders'
})

// Customer orders/invoices
const orders = computed(() => {
  const response = ordersData.value as { data?: any[] } | any[] | null
  const items = Array.isArray(response) ? response : response?.data
  return items || []
})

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

// Format currency
const formatCurrency = (amount: number, currency = 'usd') => {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency.toUpperCase()
  }).format(amount / 100)
}

// Order status color
const getOrderStatusColor = (status: string) => {
  switch (status) {
    case 'paid': return 'success'
    case 'pending': return 'warning'
    case 'refunded': return 'error'
    default: return 'neutral'
  }
}
</script>

<template>
  <div class="space-y-4">
    <!-- Payment History Card -->
    <div class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
      <div class="p-4 border-b border-gray-200 dark:border-gray-700">
        <h3 class="text-lg font-semibold text-gray-900 dark:text-white">Payment History</h3>
        <p class="text-sm text-gray-500">View your past payments and download invoices</p>
      </div>
      
      <div v-if="orders.length > 0" class="divide-y divide-gray-200 dark:divide-gray-700">
        <div 
          v-for="order in orders" 
          :key="order.id"
          class="p-4 flex items-center justify-between hover:bg-gray-50 dark:hover:bg-gray-700/50"
        >
          <div class="flex items-center gap-4">
            <div class="p-2 bg-gray-100 dark:bg-gray-700 rounded">
              <UIcon name="i-lucide-receipt" class="h-5 w-5 text-gray-500" />
            </div>
            <div>
              <div class="font-medium text-gray-900 dark:text-white">
                {{ order.product?.name || 'Payment' }}
              </div>
              <div class="text-sm text-gray-500">
                {{ formatDate(order.createdAt) }}
              </div>
            </div>
          </div>
          <div class="flex items-center gap-4">
            <div class="text-right">
              <div class="font-medium text-gray-900 dark:text-white">
                {{ formatCurrency(order.totalAmount, order.currency) }}
              </div>
              <UBadge :color="getOrderStatusColor(order.status)" variant="subtle" size="xs">
                {{ order.status }}
              </UBadge>
            </div>
            <UButton 
              v-if="order.invoiceUrl"
              :to="order.invoiceUrl"
              target="_blank"
              variant="ghost"
              size="sm"
            >
              <UIcon name="i-lucide-download" class="h-4 w-4" />
            </UButton>
          </div>
        </div>
      </div>
      
      <div v-else class="p-8 text-center">
        <UIcon name="i-lucide-receipt" class="h-12 w-12 text-gray-300 mx-auto mb-3" />
        <p class="text-gray-500">No payment history yet</p>
        <p class="text-sm text-gray-400 mt-1">Your invoices will appear here after your first payment</p>
      </div>
    </div>

    <!-- Manage Payment Methods -->
    <div class="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
      <div class="flex items-center justify-between">
        <div>
          <h3 class="font-medium text-gray-900 dark:text-white">Payment Methods</h3>
          <p class="text-sm text-gray-500">Manage your payment methods in the customer portal</p>
        </div>
        <UButton @click="openPortal" :loading="portalLoading" variant="outline" size="sm">
          <UIcon name="i-lucide-credit-card" class="h-4 w-4 mr-1" />
          Manage
        </UButton>
      </div>
    </div>
  </div>
</template>
