<script setup lang="ts">
import { sub } from 'date-fns'
import type { DropdownMenuItem } from '@nuxt/ui'
import type { HomeFigures, PlatformHomeFigures, Period, Range } from '#layers/shell/types'

const { t } = useI18n()
const { isNotificationsSlideoverOpen } = useDashboard()
const route = useRoute()
const tenantSlug = route.params.tenant_slug

const items = computed(() => [[{
  label: t('home.newMail'),
  icon: 'i-lucide-send',
  to: `/admin/${tenantSlug}/inbox`
}]] satisfies DropdownMenuItem[][])

const range = shallowRef<Range>({
  start: sub(new Date(), { days: 14 }),
  end: new Date()
})
const period = ref<Period>('daily')

// A host's Home is its Today (#45, D104): real figures, worked out on the server
// Other organisations get 404 here (requireHostAccess), which just means "not a host"
const ghanaDay = (d: Date) => d.toISOString().slice(0, 10)
const { data: figures, error: homeError } = await useFetch<HomeFigures>(() => `/api/host/${tenantSlug}/home`, {
  query: computed(() => ({ from: ghanaDay(range.value.start), to: ghanaDay(range.value.end), period: period.value }))
})
const { profile } = useOrgProfile()
// 82Brands' Home is the platform Home (#524, D188): the same figures across every host, for sys-admins.
// The server refuses everyone else (403); then the page says so instead of showing figures.
const isPlatform = computed(() => !!profile.value?.isPlatform)
const { data: platformFigures, error: platformError, execute: loadPlatform } = useFetch<PlatformHomeFigures>('/api/admin/platform/home', {
  query: computed(() => ({ from: ghanaDay(range.value.start), to: ghanaDay(range.value.end), period: period.value })),
  immediate: false,
  watch: false
})
watch([isPlatform, range, period], () => { if (isPlatform.value) loadPlatform() }, { immediate: true, deep: true })
const platformRefused = computed(() => platformError.value?.statusCode === 403 || platformError.value?.statusCode === 401)
const platformFailed = computed(() => platformError.value && !platformRefused.value ? platformError.value : null)
const isHost = computed(() => profile.value ? profile.value.isHost : !!figures.value)
// A partner-only organisation's Home is its partner Home (#64, D169)
const partnerOnly = computed(() => !!profile.value?.isPartner && !profile.value.isHost && !profile.value.isPlatform)
// A business that signed itself up and isn't approved yet (#68, D291)
const applying = computed(() => !!profile.value?.application && profile.value.application.status !== 'approved' && !profile.value.isHost)
// A tour organiser has no back office (#892, D415): their page and trips are at /organise
watch(() => profile.value?.application?.kind, (kind) => { if (kind === 'organiser') navigateTo('/organise', { external: true, replace: true }) }, { immediate: true })
const figuresError = computed(() => homeError.value && homeError.value.statusCode !== 404 ? homeError.value : null)
</script>

<template>
  <UDashboardPanel id="home">
    <template #header>
      <UDashboardNavbar :title="t('home.title')" :ui="{ right: 'gap-3' }">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>

        <template #right>
          <UTooltip v-if="!partnerOnly && !applying" text="Notifications" :shortcuts="['N']">
            <UButton
              color="neutral"
              variant="ghost"
              square
              aria-label="Notifications"
              @click="isNotificationsSlideoverOpen = true"
            >
              <UChip color="error" inset>
                <UIcon name="i-lucide-bell" class="size-5 shrink-0" />
              </UChip>
            </UButton>
          </UTooltip>

          <UDropdownMenu v-if="!partnerOnly && !applying" :items="items">
            <UButton icon="i-lucide-plus" size="md" class="rounded-full" aria-label="New" />
          </UDropdownMenu>
          <HelpButton />
        </template>
      </UDashboardNavbar>

      <UDashboardToolbar v-if="!partnerOnly && !applying">
        <template #left>
          <template v-if="isHost || (isPlatform && (platformFigures || platformFailed))">
            <HomeDateRangePicker v-model="range" class="-ms-1" />
            <HomePeriodSelect v-model="period" :range="range" />
          </template>
        </template>
      </UDashboardToolbar>
    </template>

    <template #body>
      <template v-if="isHost">
        <UAlert v-if="figuresError" color="error" variant="subtle" title="Could not load the figures" :description="figuresError.statusMessage || figuresError.message" />
        <HomeFirstSteps v-if="profile?.application" :slug="String(tenantSlug)" />
        <HomeStats v-if="figures" :figures="figures" />
        <HostTodayLists />
        <HostChecksDue />
        <HomeChart v-if="figures" :figures="figures" />
        <HomeAssistants :range="range" />
        <HomeSales v-if="figures" :figures="figures" />
      </template>
      <template v-else-if="isPlatform && !platformRefused">
        <UAlert v-if="platformFailed" color="error" variant="subtle" title="Could not load the figures" :description="platformFailed.statusMessage || platformFailed.message" />
        <template v-if="platformFigures">
          <HomePlatformStats :figures="platformFigures" />
          <HomePlatformLinks :slug="String(tenantSlug)" />
          <HomePlatformChart :figures="platformFigures" />
          <HomePlatformLatest :figures="platformFigures" />
        </template>
      </template>
      <template v-else-if="partnerOnly">
        <HomeFirstSteps v-if="profile?.application" :slug="String(tenantSlug)" partner :cars="profile.carOwner" />
        <PartnerHome :slug="String(tenantSlug)" />
      </template>
      <HomeApplication v-else-if="applying && profile!.application!.kind !== 'organiser'" :slug="String(tenantSlug)" :status="profile!.application!.status" :kind="profile!.application!.kind === 'creator' ? 'creator' : 'host'" />
      <UCard v-else>
        <p class="text-sm text-muted">
          {{ isPlatform ? "82Brands' figures across all hosts show here for sys-admins." : "Bookings, guests and money show here in a host organisation. Use the menu for this organisation's pages." }}
        </p>
      </UCard>
    </template>
  </UDashboardPanel>
</template>

<i18n src="./i18n.json"></i18n>
