<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

const { t } = useI18n()
const route = useRoute()
const tenantSlug = route.params.tenant_slug

const links = computed<NavigationMenuItem[][]>(() => [[{
  label: 'Overview',
  icon: 'i-lucide-layout-dashboard',
  to: `/${tenantSlug}/billing`,
  exact: true
}, {
  label: 'Invoices',
  icon: 'i-lucide-receipt',
  to: `/${tenantSlug}/billing/invoices`
}, {
  label: 'Usage',
  icon: 'i-lucide-bar-chart-3',
  to: `/${tenantSlug}/billing/usage`
}]])
</script>

<template>
  <UDashboardPanel id="billing" :ui="{ body: 'lg:py-12' }">
    <template #header>
      <UDashboardNavbar title="Billing">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
      </UDashboardNavbar>

      <UDashboardToolbar>
        <UNavigationMenu :items="links" highlight class="-mx-1 flex-1" />
      </UDashboardToolbar>
    </template>

    <template #body>
      <div class="p-6 space-y-6 max-w-5xl">
        <NuxtPage />
      </div>
    </template>
  </UDashboardPanel>
</template>
