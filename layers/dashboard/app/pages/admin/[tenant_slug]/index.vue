<script setup lang="ts">
import { sub } from 'date-fns'
import type { DropdownMenuItem } from '@nuxt/ui'
import type { Period, Range } from '#layers/shell/types'

const { t } = useI18n()
const { isNotificationsSlideoverOpen } = useDashboard()
const route = useRoute()
const tenantSlug = route.params.tenant_slug

const items = computed(() => [[{
  label: t('home.newMail'),
  icon: 'i-lucide-send',
  to: `/admin/${tenantSlug}/inbox`
}, {
  label: t('home.newCustomer'),
  icon: 'i-lucide-user-plus',
  to: `/admin/${tenantSlug}/customers`
}]] satisfies DropdownMenuItem[][])

const range = shallowRef<Range>({
  start: sub(new Date(), { days: 14 }),
  end: new Date()
})
const period = ref<Period>('daily')
</script>

<template>
  <UDashboardPanel id="home">
    <template #header>
      <UDashboardNavbar :title="t('home.title')" :ui="{ right: 'gap-3' }">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>

        <template #right>
          <UTooltip text="Notifications" :shortcuts="['N']">
            <UButton
              color="neutral"
              variant="ghost"
              square
              @click="isNotificationsSlideoverOpen = true"
            >
              <UChip color="error" inset>
                <UIcon name="i-lucide-bell" class="size-5 shrink-0" />
              </UChip>
            </UButton>
          </UTooltip>

          <UDropdownMenu :items="items">
            <UButton icon="i-lucide-plus" size="md" class="rounded-full" />
          </UDropdownMenu>
          <SampleDataBadge />
          <HelpButton />
        </template>
      </UDashboardNavbar>

      <UDashboardToolbar>
        <template #left>
          <HomeDateRangePicker v-model="range" class="-ms-1" />
          <HomePeriodSelect v-model="period" :range="range" />
        </template>
      </UDashboardToolbar>
    </template>

    <template #body>
      <SampleDataBadge strip class="-mx-4 -mt-4 sm:mx-0 sm:mt-0" />
      <HomeUsage />
      <HomeStats :period="period" :range="range" />
      <HomeChart :period="period" :range="range" />
      <HomeSales :period="period" :range="range" />
    </template>
  </UDashboardPanel>
</template>

<i18n src="./i18n.json"></i18n>
