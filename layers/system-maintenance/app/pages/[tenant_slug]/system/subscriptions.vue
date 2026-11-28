<i18n src="./i18n.json"></i18n>

<script setup lang="ts">
interface Subscription {
  id: string
  stripeCustomerId: string
  plan: string
  status: string
  periodStart: string | null
  periodEnd: string | null
  seats: number | null
}

const { t } = useI18n()

const filters: AdminTableFilter[] = reactive([
  {
    name: t('global.page.status'),
    field: 'status',
    type: 'tabs',
    items: [
      { label: t('global.page.all'), id: '' },
      { label: t('subscription.status.active'), id: 'active' },
      { label: t('subscription.status.trialing'), id: 'trialing' },
      { label: t('subscription.status.incomplete'), id: 'incomplete' },
      { label: t('subscription.status.incompleteExpired'), id: 'incomplete_expired' },
      { label: t('subscription.status.paused'), id: 'paused' },
      { label: t('subscription.status.canceled'), id: 'canceled' },
      { label: t('subscription.status.pastDue'), id: 'past_due' },
      { label: t('subscription.status.unpaid'), id: 'unpaid' }
    ],
    value: ''
  }
])

const columns: AdminTableColumn<Subscription>[] = [
  {
    accessorKey: 'id',
    header: 'ID'
  },
  {
    accessorKey: 'stripeCustomerId',
    header: t('subscription.customerId')
  },
  {
    accessorKey: 'plan',
    header: t('subscription.plan')
  },
  {
    accessorKey: 'status',
    header: t('global.page.status')
  },
  {
    accessorKey: 'period',
    header: t('subscription.period')
  },
  {
    accessorKey: 'seats',
    header: t('subscription.seats')
  }
]

const getStatusColor = (status: string): 'primary' | 'success' | 'info' | 'warning' | 'error' | 'neutral' => {
  switch (status) {
    case 'active':
      return 'success'
    case 'trialing':
      return 'info'
    case 'paused':
    case 'incomplete':
    case 'incomplete_expired':
      return 'warning'
    case 'canceled':
    case 'past_due':
    case 'unpaid':
      return 'error'
    default:
      return 'neutral'
  }
}

// Fetch status counts for tabs
const fetchStatusCounts = async () => {
  try {
    const statusCount = await $fetch<ColumnCount[]>('/api/admin/count/subscription/status')
    statusCount?.forEach((item) => {
      const tabFilter = filters[0] as FilterTabs
      const status = tabFilter.items?.find(s => s.id === item.column)
      if (status) {
        status.count = item.count
      }
    })
  } catch (e) {
    console.error('Failed to fetch status counts', e)
  }
}

// Initial fetch of counts
fetchStatusCounts()

const fetchData: FetchDataFn<Subscription> = async ({ page, limit, sort, filter }) => {
  const result = await $fetch<PageData<Subscription>>('/api/admin/list/subscription', {
    query: {
      page,
      limit,
      sort: JSON.stringify(sort.map((item) => {
        return [item.field, item.order]
      })),
      filter: JSON.stringify(filter)
    }
  })
  return {
    data: result.data,
    total: result.total
  }
}

</script>

<template>
  <div class="h-full overflow-auto p-4">
    <AdminTable
      ref="table"
      :columns="columns"
      :filters="filters"
      :fetch-data="fetchData"
    >
      <template #status-cell="{ row: { original } }">
        <UBadge
          :color="getStatusColor(original.status)"
          :label="t(`subscription.status.${original.status.replace('_', '')}`)"
        />
      </template>
      <template #period-cell="{ row: { original } }">
        <ClientOnly v-if="original.periodStart && original.periodEnd">
          <span>{{ formatToDay(original.periodStart) }} ~ {{ formatToDay(original.periodEnd) }}</span>
        </ClientOnly>
      </template>
    </AdminTable>
  </div>
</template>
