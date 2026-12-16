<script setup lang="ts">
/**
 * Bookings (#45, D104): search by code or the guest's name, phone or email,
 * filter by status and upcoming or past, open one. docs/manual/17-bookings.md
 *
 * From Home's AI assistants card (#431): `came` (made, sent or ai),
 * `assistant` and the days they were made (`madeFrom`, `madeTo`) come in the
 * address and show as one filter with a way to clear it. They name no guest.
 */
import type { TableColumn } from '@nuxt/ui'
import { STATUS_LABEL, staffCedis } from '../../../../../shared/utils/staff'
import { AI_NAMES } from '../../../../../../catalogue/shared/utils/aiTraffic'

interface Row { code: string, status: string, theme: string, date: string, nights: number | null, guests: number, contactName: string, totalPesewas: number | null, netPesewas: number, createdVia: string, createdAt: string, came: { way: 'made' | 'sent', who: string } | null }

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
// Where they came from (#431): set by Home's AI assistants card, cleared here
const DAY = /^\d{4}-\d{2}-\d{2}$/
const pick = (v: unknown, ok: (s: string) => boolean) => typeof v === 'string' && ok(v) ? v : undefined
const came = ref(pick(route.query.came, v => ['made', 'sent', 'ai'].includes(v)))
const assistant = ref(pick(route.query.assistant, v => /^[a-z0-9._-]{1,80}$/.test(v)))
const madeFrom = ref(pick(route.query.madeFrom, v => DAY.test(v)))
const madeTo = ref(pick(route.query.madeTo, v => DAY.test(v)))
const assistantName = (who: string) => (AI_NAMES as Record<string, string>)[who] ?? who
const cameFilter = computed(() => came.value || assistant.value || madeFrom.value
  ? [
      came.value === 'made' ? 'Made by assistants' : came.value === 'sent' ? 'Sent by assistants' : 'From AI assistants',
      assistant.value ? assistantName(assistant.value) : null,
      madeFrom.value && madeTo.value ? `made ${madeFrom.value} to ${madeTo.value}` : null
    ].filter(Boolean).join(' · ')
  : null)
function clearCame() {
  came.value = assistant.value = madeFrom.value = madeTo.value = undefined
  when.value = 'upcoming'
}
const search = refDebounced(q, 300)
const query = computed(() => ({
  ...(search.value.trim() ? { q: search.value.trim() } : {}),
  ...(status.value !== 'all' ? { status: status.value } : {}),
  when: when.value,
  page: page.value,
  came: came.value,
  assistant: assistant.value,
  madeFrom: madeFrom.value,
  madeTo: madeTo.value
}))
watch([search, status, when, came, assistant, madeFrom], () => { page.value = 1 })
watch(query, v => router.replace({ query: { status: v.status, when: v.when, page: v.page > 1 ? v.page : undefined, came: v.came, assistant: v.assistant, madeFrom: v.madeFrom, madeTo: v.madeTo } }))

const { data, error, status: loading } = await useFetch<{ bookings: Row[], total: number, page: number, pageSize: number, truncated: boolean }>(() => `/api/host/${slug.value}/bookings`, { query })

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
const cameWords = (r: Row) => r.came ? ` · ${r.came.way === 'made' ? 'made by' : 'sent by'} ${assistantName(r.came.who)}` : (r.createdVia === 'agent' ? ' · by an agent' : '')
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
        h('p', { class: 'text-xs text-muted' }, `${row.original.code} · ${row.original.theme}${cameWords(row.original)}`),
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
      <div v-if="cameFilter" class="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <UBadge color="primary" variant="subtle" size="lg" icon="i-lucide-bot">{{ cameFilter }}</UBadge>
        <UButton label="Show all bookings" color="neutral" variant="link" size="sm" icon="i-lucide-x" @click="clearCame" />
        <span v-if="data?.truncated" class="w-full text-xs text-warning">Only the first 20,000 tagged bookings were looked through: narrow the dates to see them all.</span>
      </div>
      <UAlert v-if="error" color="error" variant="subtle" title="Could not load bookings" :description="error.statusMessage || error.message" class="mb-4" />
      <UTable :data="data?.bookings ?? []" :columns="columns" :loading="loading === 'pending'" class="rounded-lg border border-default" :empty="search || cameFilter ? 'No booking matches.' : 'No bookings here yet.'" />
      <div v-if="data && data.total > data.pageSize" class="mt-3 flex items-center justify-between text-sm text-muted">
        <span>{{ data.total }} bookings</span>
        <UPagination v-model:page="page" :total="data.total" :items-per-page="data.pageSize" />
      </div>
    </template>
  </UDashboardPanel>
</template>
