<script setup lang="ts">
/**
 * Bookings (#45, D104): search by code or the guest's name, phone or email,
 * filter by status and upcoming or past, open one. docs/manual/17-bookings.md
 */
import type { TableColumn } from '@nuxt/ui'
import { STATUS_LABEL, staffCedis } from '../../../../../shared/utils/staff'

interface Row { code: string, status: string, theme: string, date: string, nights: number | null, guests: number, contactName: string, totalPesewas: number | null, netPesewas: number, createdVia: string, createdAt: string }

const route = useRoute()
const router = useRouter()
const slug = computed(() => route.params.tenant_slug as string)

// The search words may be a guest's name, phone or email: they stay out of the address bar
// and browser history, kept only for this tab (sessionStorage) so Back finds them again
const SEARCH_KEY = 'senchi-bookings-search'
const q = ref('')
onMounted(() => {
  try { q.value = sessionStorage.getItem(SEARCH_KEY) ?? '' }
  catch { /* storage refused: start empty */ }
})
watch(q, (v) => {
  try {
    if (v) sessionStorage.setItem(SEARCH_KEY, v)
    else sessionStorage.removeItem(SEARCH_KEY)
  }
  catch { /* storage refused: nothing kept */ }
})
const status = ref(String(route.query.status ?? 'all'))
const when = ref(String(route.query.when ?? 'upcoming'))
const page = ref(Number(route.query.page ?? 1) || 1)
const search = refDebounced(q, 300)
const query = computed(() => ({
  ...(search.value.trim() ? { q: search.value.trim() } : {}),
  ...(status.value !== 'all' ? { status: status.value } : {}),
  when: when.value,
  page: page.value
}))
watch([search, status, when], () => { page.value = 1 })
watch(query, v => router.replace({ query: { status: v.status, when: v.when, page: v.page > 1 ? v.page : undefined } }))

const { data, error, status: loading } = await useFetch<{ bookings: Row[], total: number, page: number, pageSize: number }>(() => `/api/host/${slug.value}/bookings`, { query })

const STATUS_ITEMS = [
  { label: 'Any status', value: 'all' },
  { label: 'Still open', value: 'active' },
  ...Object.entries(STATUS_LABEL).map(([value, s]) => ({ label: s.label, value }))
]
const WHEN_ITEMS = [{ label: 'Upcoming', value: 'upcoming' }, { label: 'Past', value: 'past' }, { label: 'All dates', value: 'all' }]

const UBadge = resolveComponent('UBadge')
const NuxtLink = resolveComponent('NuxtLink')
const statusOf = (status: string) => STATUS_LABEL[status] ?? { label: status, color: 'neutral' as const }
const dayText = (r: Row) => `${r.date}${r.nights ? ` · ${r.nights} ${r.nights === 1 ? 'night' : 'nights'}` : ''} · ${r.guests}`
const moneyText = (r: Row) => `${staffCedis(r.netPesewas)} / ${staffCedis(r.totalPesewas)}`
const wide = { class: { th: 'hidden sm:table-cell', td: 'hidden sm:table-cell' } }
const columns: TableColumn<Row>[] = [
  {
    accessorKey: 'code',
    header: 'Booking',
    // On a phone the other columns are hidden, so the day, status and money come under the name
    cell: ({ row }) => {
      const s = statusOf(row.original.status)
      return h('div', { class: 'min-w-0' }, [
        h(NuxtLink, { to: `/admin/${slug.value}/bookings/${row.original.code}`, class: 'font-medium text-highlighted hover:underline' }, () => row.original.contactName),
        h('p', { class: 'text-xs text-muted' }, `${row.original.code} · ${row.original.theme}${row.original.createdVia === 'agent' ? ' · by an agent' : ''}`),
        h('div', { class: 'mt-1 flex flex-wrap items-center gap-2 text-xs text-muted sm:hidden' }, [
          h(UBadge, { color: s.color, variant: 'subtle', size: 'sm' }, () => s.label),
          h('span', dayText(row.original)),
          h('span', { class: 'tabular-nums' }, moneyText(row.original))
        ])
      ])
    }
  },
  {
    accessorKey: 'date',
    header: 'Day',
    meta: wide,
    cell: ({ row }) => h('span', { class: 'whitespace-nowrap' }, dayText(row.original))
  },
  {
    accessorKey: 'status',
    header: 'Status',
    meta: wide,
    cell: ({ row }) => {
      const s = statusOf(row.original.status)
      return h(UBadge, { color: s.color, variant: 'subtle' }, () => s.label)
    }
  },
  {
    id: 'money',
    header: 'Paid / total',
    meta: wide,
    cell: ({ row }) => h('span', { class: 'whitespace-nowrap tabular-nums' }, moneyText(row.original))
  }
]
</script>

<template>
  <UDashboardPanel id="bookings">
    <template #header>
      <UDashboardNavbar title="Bookings">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <UButton :to="`/admin/${slug}`" icon="i-lucide-house" color="neutral" variant="ghost" label="Home" />
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div class="mb-3 flex flex-wrap gap-2">
        <UInput v-model="q" icon="i-lucide-search" placeholder="Code, name, phone or email" class="w-full sm:w-80" aria-label="Search bookings" />
        <USelect v-model="status" :items="STATUS_ITEMS" class="w-48" aria-label="Status" />
        <USelect v-model="when" :items="WHEN_ITEMS" class="w-36" aria-label="When" />
      </div>
      <UAlert v-if="error" color="error" variant="subtle" title="Could not load bookings" :description="error.statusMessage || error.message" class="mb-4" />
      <UTable :data="data?.bookings ?? []" :columns="columns" :loading="loading === 'pending'" class="rounded-lg border border-default" :empty="search ? 'No booking matches.' : 'No bookings here yet.'" />
      <div v-if="data && data.total > data.pageSize" class="mt-3 flex items-center justify-between text-sm text-muted">
        <span>{{ data.total }} bookings</span>
        <UPagination v-model:page="page" :total="data.total" :items-per-page="data.pageSize" />
      </div>
    </template>
  </UDashboardPanel>
</template>
