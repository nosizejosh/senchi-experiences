<i18n src="./i18n.json"></i18n>

<script setup lang="ts">
/**
 * System → Audit log (#79): every recorded action across the platform, in a
 * sortable Nuxt UI table. Sorting and paging run on the server, so they cover
 * all events, not just the page on screen. Expand a row to see its details.
 */
import type { TableColumn } from '@nuxt/ui'
import type { SortingState } from '@tanstack/vue-table'

const UButton = resolveComponent('UButton')
const UBadge = resolveComponent('UBadge')

const { t } = useI18n()

interface AuditRow {
  id: number
  userId: string | null
  userName: string | null
  userEmail: string | null
  category: string
  action: string
  targetType: string | null
  targetId: string | null
  ipAddress: string | null
  status: string
  details: string | null
  createdAt: string
}

// Filters
const category = ref('')
const status = ref('all')
const search = ref('')
const searchDebounced = refDebounced(search, 300)

// Sorting (server-side) and paging
const sorting = ref<SortingState>([{ id: 'createdAt', desc: true }])
const page = ref(1)
const limit = ref(20)
watch([category, status, searchDebounced, limit, sorting], () => { page.value = 1 })

const { data: auditData, pending, refresh } = await useFetch<{ data: AuditRow[], total: number, totalPages: number }>('/api/admin/audit-logs', {
  query: computed(() => ({
    page: page.value,
    limit: limit.value,
    sortBy: sorting.value[0]?.id ?? 'createdAt',
    sortDir: sorting.value[0]?.desc === false ? 'asc' : 'desc',
    ...(category.value && { category: category.value }),
    ...(status.value !== 'all' && { status: status.value }),
    ...(searchDebounced.value && { search: searchDebounced.value })
  }))
})

const logs = computed(() => auditData.value?.data || [])
const total = computed(() => auditData.value?.total || 0)

const categoryTabs = [
  { label: t('global.page.all'), value: '' },
  { label: t('auditLog.categories.auth'), value: 'auth' },
  { label: 'Organisations', value: 'organization' },
  { label: t('auditLog.categories.payment'), value: 'payment' },
  { label: t('auditLog.categories.email'), value: 'email' }
]

const statusOptions = [
  { label: t('global.page.all'), value: 'all' },
  { label: t('auditLog.status.success'), value: 'success' },
  { label: t('auditLog.status.failure'), value: 'failure' },
  { label: t('auditLog.status.pending'), value: 'pending' }
]

const formatDate = (d: string) => new Date(d).toLocaleString('en-GB', {
  day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit'
})
const statusColor = (s: string) => ({ success: 'success', failure: 'error', pending: 'warning' } as Record<string, any>)[s] ?? 'neutral'

/** A header button that cycles the column's sort: descending → ascending. */
function sortableHeader(label: string) {
  return ({ column }: any) => {
    const sorted = column.getIsSorted()
    return h(UButton, {
      color: 'neutral',
      variant: 'ghost',
      label,
      icon: sorted ? (sorted === 'asc' ? 'i-lucide-arrow-up-narrow-wide' : 'i-lucide-arrow-down-wide-narrow') : 'i-lucide-arrow-up-down',
      class: '-mx-2.5',
      // none → ascending, ascending → descending, descending → ascending
      onClick: () => column.toggleSorting(sorted === 'asc')
    })
  }
}

const columns: TableColumn<AuditRow>[] = [
  {
    id: 'expand',
    cell: ({ row }) => h(UButton, {
      color: 'neutral',
      variant: 'ghost',
      size: 'xs',
      icon: 'i-lucide-chevron-down',
      square: true,
      'aria-label': 'Show details',
      ui: { leadingIcon: ['transition-transform', row.getIsExpanded() ? 'duration-200 rotate-180' : ''] },
      onClick: () => row.toggleExpanded()
    })
  },
  { accessorKey: 'createdAt', header: sortableHeader('When'), cell: ({ row }) => h('span', { class: 'whitespace-nowrap text-muted' }, formatDate(row.original.createdAt)) },
  {
    id: 'who',
    header: 'Who',
    cell: ({ row }) => row.original.userEmail
      ? h('div', { class: 'leading-tight' }, [h('div', row.original.userName || ''), h('div', { class: 'text-xs text-muted' }, row.original.userEmail)])
      : h('span', { class: 'text-muted' }, row.original.userId ? 'Deleted user' : 'System')
  },
  { accessorKey: 'category', header: sortableHeader('Category'), cell: ({ row }) => h(UBadge, { variant: 'subtle', color: 'neutral' }, () => row.original.category) },
  { accessorKey: 'action', header: sortableHeader('Action'), cell: ({ row }) => h('span', { class: 'font-mono text-xs' }, row.original.action) },
  {
    accessorKey: 'targetType',
    header: sortableHeader('Target'),
    cell: ({ row }) => row.original.targetType
      ? h('div', { class: 'leading-tight' }, [h('div', row.original.targetType), h('div', { class: 'font-mono text-xs text-muted truncate max-w-48' }, row.original.targetId || '')])
      : h('span', { class: 'text-muted' }, '—')
  },
  { accessorKey: 'status', header: sortableHeader('Status'), cell: ({ row }) => h(UBadge, { color: statusColor(row.original.status), variant: 'subtle' }, () => row.original.status) }
]

function prettyDetails(details: string | null) {
  if (!details) return 'No details recorded.'
  try {
    return JSON.stringify(JSON.parse(details), null, 2)
  } catch {
    return details
  }
}
</script>

<template>
  <div class="p-4 pb-16 space-y-4">
    <!-- Nothing is written here since #1037 (D427) -->
    <UAlert color="neutral" variant="subtle" icon="i-lucide-history" title="The old log, kept to look things up" description="It stopped when Activity took over: everything since is there." :actions="[{ label: 'Open Activity', to: '/admin/82brands/system/activity', color: 'neutral', variant: 'outline' }]" />
    <div class="flex flex-wrap items-center gap-2">
      <UButton
        v-for="tab in categoryTabs"
        :key="tab.value"
        :color="category === tab.value ? 'primary' : 'neutral'"
        :variant="category === tab.value ? 'solid' : 'ghost'"
        size="sm"
        :label="tab.label"
        @click="category = tab.value"
      />
    </div>

    <div class="flex flex-wrap items-center gap-3">
      <UInput v-model="search" placeholder="Search action, target or email" icon="i-lucide-search" class="w-72" />
      <USelect v-model="status" :items="statusOptions" class="w-40" aria-label="Show events" />
      <UButton icon="i-lucide-refresh-cw" variant="ghost" :loading="pending" aria-label="Refresh" @click="() => refresh()" />
      <span class="text-sm text-muted ml-auto">{{ total }} events</span>
    </div>

    <UTable
      v-model:sorting="sorting"
      :sorting-options="{ manualSorting: true }"
      :data="logs"
      :columns="columns"
      :loading="pending"
      empty="No audit events match these filters."
      class="border border-default rounded-lg"
      :ui="{ th: 'whitespace-nowrap', td: 'align-top' }"
    >
      <template #expanded="{ row }">
        <div class="grid gap-2 text-sm sm:grid-cols-[8rem_1fr]">
          <span class="text-muted">Event ID</span><span class="font-mono">{{ row.original.id }}</span>
          <span class="text-muted">IP address</span><span class="font-mono">{{ row.original.ipAddress || '—' }}</span>
          <span class="text-muted">Target ID</span><span class="font-mono break-all">{{ row.original.targetId || '—' }}</span>
          <span class="text-muted">Details</span>
          <pre class="text-xs whitespace-pre-wrap break-all bg-elevated rounded p-2">{{ prettyDetails(row.original.details) }}</pre>
        </div>
      </template>
    </UTable>

    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-2 text-sm text-muted">
        Rows per page
        <USelect v-model="limit" :items="[10, 20, 50, 100]" class="w-20" aria-label="Rows per page" />
      </div>
      <UPagination v-model:page="page" :items-per-page="limit" :total="total" />
    </div>
  </div>
</template>
