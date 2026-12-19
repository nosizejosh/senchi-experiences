<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

const { t } = useI18n()
const route = useRoute()
const tenantSlug = route.params.tenant_slug

const links = computed<NavigationMenuItem[][]>(() => [[{
  label: t('settings.profile'),
  icon: 'i-lucide-user',
  to: `/admin/${tenantSlug}/settings`,
  exact: true
}, {
  label: t('settings.organizations'),
  icon: 'i-lucide-building-2',
  to: `/admin/${tenantSlug}/settings/organizations`
}, {
  label: t('settings.members'),
  icon: 'i-lucide-users',
  to: `/admin/${tenantSlug}/settings/members`
}, {
  // Password and two-step sign-in (#48)
  label: t('settings.security'),
  icon: 'i-lucide-lock',
  to: `/admin/${tenantSlug}/settings/security`
}, {
  label: t('settings.roles'),
  icon: 'i-lucide-shield-check',
  to: `/admin/${tenantSlug}/settings/roles`
}], [{
  // Our in-app manual (D92), not the starter's (#371)
  label: t('settings.documentation'),
  icon: 'i-lucide-book-open',
  to: `/admin/${tenantSlug}/help`
}]])
</script>

<template>
  <UDashboardPanel id="settings" :ui="{ body: 'lg:py-12' }">
    <template #header>
      <UDashboardNavbar :title="t('nav.settings')">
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
      <!-- It scrolls on a phone when a page runs long, so it takes keyboard focus (#471: axe in CI) -->
      <div class="flex flex-col gap-4 sm:gap-6 lg:gap-12 w-full lg:max-w-2xl mx-auto" tabindex="0" role="region" aria-label="Settings">
        <NuxtPage />
      </div>
    </template>
  </UDashboardPanel>
</template>
