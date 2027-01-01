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
const applying = computed(() => !!orgProfile.value?.application && orgProfile.value.application.status !== 'approved')
const isHostOrg = computed(() => !!orgProfile.value?.isHost)
// Partner pages (#64, D169): a partner-only organisation's Home is its partner Home;
// an organisation that is a host too gets "To answer" beside its host pages
const isPartnerOrg = computed(() => !!orgProfile.value?.isPartner)
const partnerOnly = computed(() => isPartnerOrg.value && !isHostOrg.value && !orgProfile.value?.isPlatform)
// Files: the organisation's owners and admins, and sys-admins (#267, D164)
const canUseFiles = computed(() => canUseOrgFiles(orgProfile.value?.myRole, (user.value as { role?: string } | null)?.role === 'sys-admin'))
// Design system mode (D36): partner colours for a partner-only organisation,
// back office for hosts and the platform (an organisation that is both is a host), except on its partner pages (#64, D169)
const onPartnerPage = computed(() => /^\/admin\/[^/]+\/partner(\/|$)/.test(route.path))
const dsMode = computed(() => orgProfile.value?.isPartner && (onPartnerPage.value || (!orgProfile.value?.isHost && !orgProfile.value?.isPlatform)) ? 'partner' : 'backoffice')
// Dark is a choice made in the user menu, back office only (#143, D303)
const { appearance } = useBackofficeAppearance()
useHead(() => ({ htmlAttrs: { 'data-mode': dsMode.value, class: appearance.value === 'dark' ? 'dark' : '' } }))

const links = computed<NavigationMenuItem[][]>(() => [[{
  label: t('nav.home'),
  icon: 'i-lucide-house',
  to: `/admin/${tenantSlug.value}`,
  exact: true,
  onSelect: () => {
    open.value = false
  }
}, ...(applying.value ? [{
  // A business that signed itself up: its application, until 82Brands approves it (#68, D291)
  label: 'Your application',
  icon: 'i-lucide-clipboard-list',
  to: `/admin/${tenantSlug.value}/apply`,
  onSelect: () => {
    open.value = false
  }
}] : []), ...(orgProfile.value?.tripDays ? [{
  // Today's and tomorrow's trips for whoever is on duty (#1112, D474)
  label: 'Trip days',
  icon: 'i-lucide-route',
  to: `/admin/${tenantSlug.value}/trip-days`,
  onSelect: () => {
    open.value = false
  }
}] : []), ...(isPartnerOrg.value ? [
  ...(partnerOnly.value ? [] : [{
    label: 'To answer',
    icon: 'i-lucide-bell-ring',
    to: `/admin/${tenantSlug.value}/partner`,
    exact: true,
    onSelect: () => {
      open.value = false
    }
  }]), ...(orgProfile.value?.carOwner ? [] : [{
    // What the partner offers, in its own words (#138, D292). Not for somebody who only hires out cars (#1120)
    label: partnerOnly.value ? 'Your experiences' : 'Partner experiences',
    icon: 'i-lucide-map',
    to: `/admin/${tenantSlug.value}/partner/experiences`,
    onSelect: () => {
      open.value = false
    }
  }]), {
    // The partner's own stops by day, and their payouts and statements (#64, D169)
    label: partnerOnly.value ? 'Trips' : 'Partner trips',
    icon: 'i-lucide-calendar-days',
    to: `/admin/${tenantSlug.value}/partner/trips`,
    onSelect: () => {
      open.value = false
    }
  }, {
    // Who drives each of its pick-ups (#1112, R27)
    label: partnerOnly.value ? 'Drivers' : 'Partner drivers',
    icon: 'i-lucide-car',
    to: `/admin/${tenantSlug.value}/partner/drivers`,
    onSelect: () => {
      open.value = false
    }
  }, {
    // The cars it hires out, their papers and prices (#1118)
    label: 'Your cars',
    icon: 'i-lucide-car-front',
    to: `/admin/${tenantSlug.value}/cars`,
    onSelect: () => {
      open.value = false
    }
  }, {
    // Where guests meet them, pinned at the gate, and its link (#1307)
    label: partnerOnly.value ? 'Your gate' : 'Partner gate',
    icon: 'i-lucide-map-pin',
    to: `/admin/${tenantSlug.value}/partner/gate`,
    onSelect: () => {
      open.value = false
    }
  }, {
    label: partnerOnly.value ? 'Your money' : 'Partner money',
    icon: 'i-lucide-wallet',
    to: `/admin/${tenantSlug.value}/partner/money`,
    onSelect: () => {
      open.value = false
    }
  }, ...(orgProfile.value?.carOwner ? [] : [{
    // The stories and viewpoints they pin along a walk or a boat trip (#128, D306)
    label: 'Treasure trails',
    icon: 'i-lucide-gem',
    to: `/admin/${tenantSlug.value}/partner/trails`,
    onSelect: () => {
      open.value = false
    }
  }])] : []), ...(isHostOrg.value ? [{
  // Home is the host's Today (#45, D104); then every booking
  label: 'Bookings',
  icon: 'i-lucide-calendar-check',
  to: `/admin/${tenantSlug.value}/bookings`,
  onSelect: () => {
    open.value = false
  }
}, ...(isPartnerOrg.value ? [] : [{
  // Who drives its own pick-ups, and those of partners with no login (#1112)
  label: 'Drivers',
  icon: 'i-lucide-car',
  to: `/admin/${tenantSlug.value}/partner/drivers`,
  onSelect: () => {
    open.value = false
  }
}, {
  // The cars it hires out, their papers and prices (#1118)
  label: 'Your cars',
  icon: 'i-lucide-car-front',
  to: `/admin/${tenantSlug.value}/cars`,
  onSelect: () => {
    open.value = false
  }
}]), {
  // Every stay by night, from this site and every channel (#145, D317)
  label: 'Calendar',
  icon: 'i-lucide-calendar-range',
  to: `/admin/${tenantSlug.value}/calendar`,
  onSelect: () => {
    open.value = false
  }
}, {
  // What each partner is owed, paid and their statements (#46, D124)
  label: 'Payouts',
  icon: 'i-lucide-hand-coins',
  to: `/admin/${tenantSlug.value}/payouts`,
  onSelect: () => {
    open.value = false
  }
}, {
  // Companies, their annual rate cards and invoices (#63, D223, D224)
  label: 'Companies',
  icon: 'i-lucide-briefcase-business',
  to: `/admin/${tenantSlug.value}/companies`,
  onSelect: () => {
    open.value = false
  }
}, {
  // QR cards in the flats and what guests order from them (#66, D309)
  label: 'In-stay ordering',
  icon: 'i-lucide-qr-code',
  to: `/admin/${tenantSlug.value}/in-stay`,
  onSelect: () => {
    open.value = false
  }
}, {
  // Monthly totals by occasion for Money OS (#47, D125)
  label: 'Reports',
  icon: 'i-lucide-chart-column',
  to: `/admin/${tenantSlug.value}/reports`,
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
  onSelect: () => {
    open.value = false
  }
}, {
  label: t('nav.guests'),
  icon: 'i-lucide-users',
  to: `/admin/${tenantSlug.value}/guests`,
  onSelect: () => {
    open.value = false
  }
}] : []), ...(canUseFiles.value ? [{
  label: 'Files',
  icon: 'i-lucide-folder-lock',
  to: `/admin/${tenantSlug.value}/files`,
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
  }, {
    // What happened in this organisation (#991, D403)
    label: t('settings.activity'),
    icon: 'i-lucide-history',
    to: `/admin/${tenantSlug.value}/settings/activity`,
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
  // Feedback stays in our app (#371): a tester reports in the Test Lab, everyone
  // else emails NUXT_APP_CONTACT_EMAIL with the page in the subject. Who is a
  // tester is asked only when it's clicked, so no page pays for it.
  label: 'Feedback',
  icon: 'i-lucide-message-circle',
  onSelect: () => {
    open.value = false
    void sendFeedback()
  }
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
}])

const config = useRuntimeConfig()
async function sendFeedback () {
  const tester = await $fetch('/api/lab/me').then(() => true, () => false)
  const href = feedbackHref({ tester, contactEmail: config.public.appContactEmail as string, path: route.path, helpPath: `/admin/${tenantSlug.value}/help` })
  if (href.startsWith('mailto:')) window.location.href = href
  else await navigateTo(href)
}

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
