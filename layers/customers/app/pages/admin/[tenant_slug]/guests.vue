<script setup lang="ts">
/**
 * Guests (#383, D128): the host's guests, worked out from its bookings, one
 * per phone number (or email when a booking has no phone). Name, how to
 * reach them, their bookings and totals; "Bookings" opens their bookings.
 * Its address is /guests (D140); /customers still redirects here. docs/manual/21-guests.md
 */
import type { TableColumn } from '@nuxt/ui'

interface Guest {
  key: string
  name: string
  phone: string | null
  email: string | null
  bookings: number
  booked: number
  bookedPesewas: number
  paidPesewas: number
  nextTrip: string | null
  lastTrip: string | null
  nextAsked: string | null
  lastBookedAt: string
}

const route = useRoute()
const router = useRouter()
const slug = computed(() => route.params.tenant_slug as string)

// A guest's name, phone or email: kept out of the address bar and history, only for this tab
const SEARCH_KEY = 'senchi-guests-search'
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
const page = ref(Number(route.query.page ?? 1) || 1)
const search = refDebounced(q, 300)
const query = computed(() => ({ ...(search.value.trim() ? { q: search.value.trim() } : {}), page: page.value }))
watch(search, () => { page.value = 1 })
watch(page, v => router.replace({ query: { page: v > 1 ? v : undefined } }))

const { data, error, status } = await useFetch<{ guests: Guest[], total: number, page: number, pageSize: number }>(() => `/api/host/${slug.value}/guests`, { query })
const notHost = computed(() => error.value?.statusCode === 404)

const cedis = (p: number) => `GH₵${(p / 100).toLocaleString('en-GH', { maximumFractionDigits: 2 })}`
const tripsText = (g: Guest) => [g.nextTrip ? `next ${g.nextTrip}` : g.nextAsked ? `asked for ${g.nextAsked}, not booked yet` : '', g.lastTrip ? `last ${g.lastTrip}` : ''].filter(Boolean).join(' · ') || 'No trip yet'
const bookingsText = (g: Guest) => `${g.bookings} ${g.bookings === 1 ? 'booking' : 'bookings'}${g.booked !== g.bookings ? `, ${g.booked} booked` : ''}`
const whatsapp = (phone: string | null) => {
  const d = (phone ?? '').replace(/\D/g, '')
  return d.length >= 9 ? `https://wa.me/${d.startsWith('0') ? `233${d.slice(1)}` : d}` : null
}

/** Their bookings: the bookings list, searched by their phone (or email), all dates */
function openBookings(g: Guest) {
  try { sessionStorage.setItem('senchi-bookings-search', g.phone ?? g.email ?? g.name) }
  catch { /* storage refused: the list opens unsearched */ }
  navigateTo({ path: `/admin/${slug.value}/bookings`, query: { when: 'all' } })
}

const UButton = resolveComponent('UButton')
const ULink = resolveComponent('ULink')
const wide = { class: { th: 'hidden sm:table-cell', td: 'hidden sm:table-cell' } }
const columns: TableColumn<Guest>[] = [
  {
    accessorKey: 'name',
    header: 'Guest',
    // On a phone the other columns are hidden, so how to reach them and the totals come under the name
    cell: ({ row }) => {
      const g = row.original
      const wa = whatsapp(g.phone)
      return h('div', { class: 'min-w-0' }, [
        h('p', { class: 'font-medium text-highlighted' }, g.name),
        h('div', { class: 'flex flex-wrap gap-x-3 text-xs text-muted' }, [
          g.phone ? (wa ? h(ULink, { to: wa, target: '_blank', rel: 'noopener', class: 'hover:underline', 'aria-label': `WhatsApp ${g.name} on ${g.phone}` }, () => g.phone) : h('span', g.phone)) : null,
          g.email ? h(ULink, { to: `mailto:${g.email}`, class: 'hover:underline break-all' }, () => g.email) : null
        ]),
        h('p', { class: 'mt-1 text-xs text-muted sm:hidden' }, `${bookingsText(g)} · ${cedis(g.paidPesewas)} paid · ${tripsText(g)}`),
        h(UButton, { 'label': 'Bookings', 'icon': 'i-lucide-calendar-check', 'color': 'neutral', 'variant': 'link', 'size': 'xs', 'class': 'mt-1 -ms-1.5 px-1.5 sm:hidden', 'aria-label': `${g.name}'s bookings`, 'onClick': () => openBookings(g) })
      ])
    }
  },
  {
    id: 'trips',
    header: 'Trips',
    meta: wide,
    cell: ({ row }) => h('span', { class: 'whitespace-nowrap' }, tripsText(row.original))
  },
  {
    id: 'bookings',
    header: 'Bookings',
    meta: wide,
    cell: ({ row }) => h('span', { class: 'whitespace-nowrap' }, bookingsText(row.original))
  },
  {
    id: 'money',
    header: 'Paid / booked',
    meta: wide,
    cell: ({ row }) => h('span', { class: 'whitespace-nowrap tabular-nums' }, `${cedis(row.original.paidPesewas)} / ${cedis(row.original.bookedPesewas)}`)
  },
  {
    id: 'open',
    meta: wide,
    header: () => h('span', { class: 'sr-only' }, 'Their bookings'),
    cell: ({ row }) => h(UButton, { label: 'Bookings', icon: 'i-lucide-calendar-check', color: 'neutral', variant: 'ghost', size: 'sm', 'aria-label': `${row.original.name}'s bookings`, onClick: () => openBookings(row.original) })
  }
]
</script>

<template>
  <UDashboardPanel id="customers">
    <template #header>
      <UDashboardNavbar title="Guests">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <UCard v-if="notHost">
        <p class="text-sm text-muted">
          Guests show here in a host organisation: everyone who has booked, from the bookings.
        </p>
      </UCard>
      <template v-else>
        <p class="mb-3 text-sm text-muted max-w-3xl">
          Everyone who has booked, from your bookings: one line per phone number (or email when a booking had no phone). Places let go at checkout don't count.
        </p>
        <div class="mb-3">
          <UInput v-model="q" icon="i-lucide-search" placeholder="Name, phone or email" class="w-full sm:w-80" aria-label="Search guests" />
        </div>
        <UAlert v-if="error" color="error" variant="subtle" title="Could not load guests" :description="error.statusMessage || error.message" class="mb-4" />
        <UTable :data="data?.guests ?? []" :columns="columns" :loading="status === 'pending'" caption="Guests" class="rounded-lg border border-default" :empty="search ? 'No guest matches.' : 'No guests yet: they show here once someone books.'" />
        <div v-if="data" class="mt-3 flex items-center justify-between text-sm text-muted">
          <span aria-live="polite">{{ data.total }} {{ data.total === 1 ? 'guest' : 'guests' }}{{ search ? ' found' : '' }}</span>
          <UPagination v-if="data.total > data.pageSize" v-model:page="page" :total="data.total" :items-per-page="data.pageSize" />
        </div>
      </template>
    </template>
  </UDashboardPanel>
</template>
