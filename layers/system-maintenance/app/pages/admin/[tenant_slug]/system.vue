<i18n src="./system/i18n.json"></i18n>

<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

const { t } = useI18n()
const route = useRoute()
const tenantSlug = route.params.tenant_slug
const { user } = useAuth()

// Guard: only system admins (user.role = 'sys-admin') may access System Maintenance
onMounted(() => {
  if ((user.value as any)?.role !== 'sys-admin') {
    navigateTo(`/admin/${tenantSlug}`)
  }
})

const links = computed<NavigationMenuItem[][]>(() => [[{
  label: t('system.auditLog'),
  icon: 'i-lucide-scroll-text',
  to: `/admin/${tenantSlug}/system`,
  exact: true
}, {
  label: t('system.dbStats'),
  icon: 'i-lucide-database',
  to: `/admin/${tenantSlug}/system/db-stats`
}, {
  label: t('system.users'),
  icon: 'i-lucide-users',
  to: `/admin/${tenantSlug}/system/users`
}, {
  label: 'Organisations',
  icon: 'i-lucide-building-2',
  to: `/admin/${tenantSlug}/system/organizations`
}, {
  label: 'Payments',
  icon: 'i-lucide-credit-card',
  to: `/admin/${tenantSlug}/system/payments`
}, {
  label: 'Themes',
  icon: 'i-lucide-palette',
  to: `/admin/${tenantSlug}/system/themes`
}, {
  label: 'Suggestions',
  icon: 'i-lucide-sparkles',
  to: `/admin/${tenantSlug}/system/suggestions`
}, {
  label: 'Test Lab',
  icon: 'i-lucide-flask-conical',
  to: `/admin/${tenantSlug}/system/test-lab`
}, {
  label: t('system.accessControl'),
  icon: 'i-lucide-shield-check',
  to: `/admin/${tenantSlug}/system/access-control`
}, {
  label: t('system.migration'),
  icon: 'i-lucide-database-backup',
  to: `/admin/${tenantSlug}/system/migration`
}]])
</script>

<template>
  <!-- The panel scrolls, so every System page does (#78); tables may still scroll inside -->
  <UDashboardPanel id="system-maintenance" :ui="{ body: 'flex-1 overflow-y-auto' }">
    <template #header>
      <UDashboardNavbar :title="t('system.title')">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
      </UDashboardNavbar>

      <UDashboardToolbar>
        <UNavigationMenu :items="links" highlight class="-mx-1 flex-1" />
      </UDashboardToolbar>
    </template>

    <template #body>
      <NuxtPage />
    </template>
  </UDashboardPanel>
</template>
