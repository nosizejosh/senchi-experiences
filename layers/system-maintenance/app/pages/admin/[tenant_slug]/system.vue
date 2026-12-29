<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

const route = useRoute()
const tenantSlug = route.params.tenant_slug
const { user } = useAuth()

// Guard: only system admins (user.role = 'sys-admin') may open System pages
onMounted(() => {
  if ((user.value as any)?.role !== 'sys-admin') {
    navigateTo(`/admin/${tenantSlug}`)
  }
})

// Two groups, one list shared with the sidebar (#296): the bar shows the group of the page on screen
const group = computed(() => systemGroupFor(route.path.split('/')[4]))
const links = computed<NavigationMenuItem[][]>(() => [group.value.pages.map(p => ({
  label: p.label,
  icon: p.icon,
  to: systemPageTo(String(tenantSlug), p),
  exact: p.path === ''
}))])
</script>

<template>
  <!-- The panel scrolls, so every System page does (#78); tables may still scroll inside -->
  <UDashboardPanel id="system-maintenance" :ui="{ body: 'flex-1 overflow-y-auto' }">
    <template #header>
      <UDashboardNavbar :title="group.label">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>

      <UDashboardToolbar>
        <UNavigationMenu :items="links" highlight class="-mx-1 flex-1" />
      </UDashboardToolbar>
    </template>

    <template #body>
      <!-- A freeze or a stop rule met, on every System page (#1089) -->
      <RuleFlags />
      <NuxtPage />
    </template>
  </UDashboardPanel>
</template>
