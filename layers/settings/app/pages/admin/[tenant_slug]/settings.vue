<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

const { t } = useI18n()
const route = useRoute()
const tenantSlug = route.params.tenant_slug
// A host's own business rules (#658, D267) and its brand add-on (#142): only a host has them
const { profile } = useOrgProfile()

// Lines with four columns need the room; a form doesn't
const wide = computed(() => route.path.endsWith('/settings/activity'))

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
}, {
  // What happened in this organisation (#991, D403)
  label: t('settings.activity'),
  icon: 'i-lucide-history',
  to: `/admin/${tenantSlug}/settings/activity`
}, ...(profile.value?.isHost
  ? [{
      label: t('settings.bookingRules'),
      icon: 'i-lucide-calendar-clock',
      to: `/admin/${tenantSlug}/settings/booking-rules`
    }, {
      label: t('settings.brand'),
      icon: 'i-lucide-palette',
      to: `/admin/${tenantSlug}/settings/brand`
    }]
  : [])], [{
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
      <div class="flex flex-col gap-4 sm:gap-6 lg:gap-12 w-full mx-auto" :class="wide ? 'lg:max-w-5xl' : 'lg:max-w-2xl'">
        <NuxtPage />
      </div>
    </template>
  </UDashboardPanel>
</template>
