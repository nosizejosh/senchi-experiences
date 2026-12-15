<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

const { t } = useI18n()
const route = useRoute()
const { user } = useAuth()

const open = ref(false)

// Get tenant slug from route params (defaults to 'tenant_slug' placeholder)
const tenantSlug = computed(() => route.params.tenant_slug || 'tenant_slug')

// The menu follows the organisation in the URL (D25): System only in the
// platform organisation (82Brands) for sys-admins; host tools only in hosts.
const { profile: orgProfile } = useOrgProfile()
// Browser tab follows the page (#77)
usePageTitle()
const canViewSystem = computed(() => (user.value as any)?.role === 'sys-admin' && !!orgProfile.value?.isPlatform)
const isHostOrg = computed(() => !!orgProfile.value?.isHost)
// Design system mode (D36): partner colours for a partner-only organisation,
// back office for hosts and the platform (an organisation that is both is a host)
const dsMode = computed(() => orgProfile.value?.isPartner && !orgProfile.value?.isHost && !orgProfile.value?.isPlatform ? 'partner' : 'backoffice')
useHead(() => ({ htmlAttrs: { 'data-mode': dsMode.value } }))

const links = computed<NavigationMenuItem[][]>(() => [[{
  label: t('nav.home'),
  icon: 'i-lucide-house',
  to: `/admin/${tenantSlug.value}`,
  exact: true,
  onSelect: () => {
    open.value = false
  }
}, ...(isHostOrg.value ? [{
  // What needs action, then every booking (#45)
  label: 'Today',
  icon: 'i-lucide-list-todo',
  to: `/admin/${tenantSlug.value}/today`,
  onSelect: () => {
    open.value = false
  }
}, {
  label: 'Bookings',
  icon: 'i-lucide-calendar-check',
  to: `/admin/${tenantSlug.value}/bookings`,
  onSelect: () => {
    open.value = false
  }
}, {
  label: 'Catalogue',
  icon: 'i-lucide-package',
  to: `/admin/${tenantSlug.value}/catalogue`,
  onSelect: () => {
    open.value = false
  }
}, {
  label: t('nav.inbox'),
  icon: 'i-lucide-inbox',
  to: `/admin/${tenantSlug.value}/inbox`,
  badge: '4',
  onSelect: () => {
    open.value = false
  }
}, {
  label: t('nav.customers'),
  icon: 'i-lucide-users',
  to: `/admin/${tenantSlug.value}/customers`,
  onSelect: () => {
    open.value = false
  }
}] : []), {
  label: t('nav.settings'),
  to: `/admin/${tenantSlug.value}/settings`,
  icon: 'i-lucide-settings',
  defaultOpen: true,
  type: 'trigger',
  children: [{
    label: t('settings.profile'),
    icon: 'i-lucide-user',
    to: `/admin/${tenantSlug.value}/settings`,
    exact: true,
    onSelect: () => {
      open.value = false
    }
  }, {
    label: t('settings.members'),
    icon: 'i-lucide-users',
    to: `/admin/${tenantSlug.value}/settings/members`,
    onSelect: () => {
      open.value = false
    }
  }, {
    label: t('settings.organizations'),
    icon: 'i-lucide-building-2',
    to: `/admin/${tenantSlug.value}/settings/organizations`,
    onSelect: () => {
      open.value = false
    }
  }, {
    label: t('settings.notifications'),
    icon: 'i-lucide-bell',
    to: `/admin/${tenantSlug.value}/settings/notifications`,
    onSelect: () => {
      open.value = false
    }
  }, {
    // Password and two-step sign-in (#48)
    label: t('settings.security'),
    icon: 'i-lucide-lock',
    to: `/admin/${tenantSlug.value}/settings/security`,
    onSelect: () => {
      open.value = false
    }
  }, {
    label: t('settings.roles'),
    icon: 'i-lucide-shield-check',
    to: `/admin/${tenantSlug.value}/settings/roles`,
    onSelect: () => {
      open.value = false
    }
  }]
},
  // System maintenance and System configuration (#296), from the list the System tab bar also reads
  ...(canViewSystem.value
    ? SYSTEM_GROUPS.map(g => ({
        label: g.label,
        to: systemPageTo(tenantSlug.value, g.pages[0]!),
        icon: g.icon,
        type: 'trigger' as const,
        children: g.pages.map(p => ({
          label: p.label,
          to: systemPageTo(tenantSlug.value, p),
          exact: p.path === '',
          onSelect: () => { open.value = false }
        }))
      }))
    : [])
], [{
  label: 'Feedback',
  icon: 'i-lucide-message-circle',
  to: 'https://github.com/nuxt-ui-templates/dashboard',
  target: '_blank'
}, {
  // Release notes (#333)
  label: 'What\'s new',
  icon: 'i-lucide-sparkles',
  to: `/admin/${tenantSlug.value}/whats-new`,
  onSelect: () => {
    open.value = false
  }
}, {
  // The in-app manual (#332)
  label: 'Help',
  icon: 'i-lucide-circle-help',
  to: `/admin/${tenantSlug.value}/help`,
  onSelect: () => {
    open.value = false
  }
}]])

const groups = computed(() => [{
  id: 'links',
  label: 'Go to',
  items: links.value.flat()
}, {
  id: 'code',
  label: 'Code',
  items: [{
    id: 'source',
    label: 'View page source',
    icon: 'i-simple-icons-github',
    to: `https://github.com/nuxt-ui-templates/dashboard/blob/main/app/pages${route.path === '/' ? '/index' : route.path}.vue`,
    target: '_blank'
  }]
}])

</script>

<template>
  <UDashboardGroup unit="rem">
    <UDashboardSidebar
      id="default"
      v-model:open="open"
      collapsible
      resizable
      class="bg-elevated/25"
      :ui="{ footer: 'lg:border-t lg:border-default' }"
    >
      <template #header="{ collapsed }">
        <TeamsMenu :collapsed="collapsed" />
      </template>

      <template #default="{ collapsed }">
        <UDashboardSearchButton :collapsed="collapsed" class="bg-transparent ring-default" />

        <UNavigationMenu
          :collapsed="collapsed"
          :items="links[0]"
          orientation="vertical"
          tooltip
          popover
        />

        <UNavigationMenu
          :collapsed="collapsed"
          :items="links[1]"
          orientation="vertical"
          tooltip
          class="mt-auto"
        />
      </template>

      <template #footer="{ collapsed }">
        <UserMenu :collapsed="collapsed" />
      </template>
    </UDashboardSidebar>

    <UDashboardSearch :groups="groups" />

    <slot />

    <NotificationsSlideover />
  </UDashboardGroup>
</template>
