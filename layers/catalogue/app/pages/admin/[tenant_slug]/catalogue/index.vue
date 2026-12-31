<script setup lang="ts">
/**
 * Catalogue (#28): a host's products and partners. Owners and admins edit;
 * members read. Prices are entered as the partner's rate; the guest price is
 * worked out by the server. docs/manual/09-catalogue.md
 */
import type { TableColumn } from '@nuxt/ui'

interface ProductRow {
  id: string
  slug: string
  name: string
  kind: string
  status: 'draft' | 'published' | 'unpublished'
  bookingMode: string
  priceBasis: string
  netRatePesewas: number | null
  publicPricePesewas: number | null
  guestPricePesewas: number | null
  /** Weekend or peak nights cost more (#209) */
  priceFrom?: boolean
  rateIsEstimate: boolean
  supplierName: string
  partnershipId: string | null
  margin: number | null
  blockers: string[]
  /** Guests' hearts in the last 30 days (#229) */
  saves30: number
}
interface PartnerRow {
  partnershipId: string
  name: string
  slug: string
  partnerType: string | null
  profileStatus: string | null
  ratesAreEstimates: boolean
  ratesFixedUntil: string | null
  checksExpired: number
  checksExpiring: number
  products: number
  published: number
}

const route = useRoute()
const slug = computed(() => route.params.tenant_slug as string)
const toast = useToast()
const { user } = useAuth()
const isSysAdmin = computed(() => (user.value as any)?.role === 'sys-admin')

const tab = ref((route.query.tab as string) || 'products')
const { data: products, refresh: refreshProducts, error: productsError } = await useFetch<{ canEdit: boolean, products: ProductRow[] }>(() => `/api/host/${slug.value}/products`)
const { data: partners, refresh: refreshPartners } = await useFetch<{ canEdit: boolean, partners: PartnerRow[] }>(() => `/api/host/${slug.value}/partners`)
// What partners sent and wait for an answer on (#138); the tab itself loads them again
const { data: sent, refresh: refreshSent } = await useFetch<{ listings: { id: string }[] }>(() => `/api/host/${slug.value}/listings`)
// Guests' words waiting to be read (#742)
const { data: rated, refresh: refreshRated } = await useFetch<{ ratings: { wordsState: string }[] }>(() => `/api/host/${slug.value}/ratings`)
const toRead = computed(() => rated.value?.ratings.filter(r => r.wordsState === 'waiting').length ?? 0)
const canEdit = computed(() => !!products.value?.canEdit)

const search = ref('')
const statusFilter = ref<'all' | 'draft' | 'published' | 'unpublished'>('all')
const shownProducts = computed(() => (products.value?.products ?? []).filter((p) => {
  if (statusFilter.value !== 'all' && p.status !== statusFilter.value) return false
  const q = search.value.trim().toLowerCase()
  return !q || p.name.toLowerCase().includes(q) || p.supplierName.toLowerCase().includes(q)
}))

const STATUS_COLOR = { draft: 'neutral', published: 'success', unpublished: 'warning' } as const
const UBadge = resolveComponent('UBadge')
const NuxtLink = resolveComponent('NuxtLink')

const productColumns: TableColumn<ProductRow>[] = [
  {
    accessorKey: 'name',
    header: 'Product',
    cell: ({ row }) => h('div', { class: 'min-w-0' }, [
      h(NuxtLink, { to: `/admin/${slug.value}/catalogue/products/${row.original.id}`, class: 'font-medium text-highlighted hover:underline' }, () => row.original.name),
      h('p', { class: 'text-xs text-muted' }, row.original.supplierName)
    ])
  },
  {
    accessorKey: 'status',
    header: 'Status',
    cell: ({ row }) => h(UBadge, { color: STATUS_COLOR[row.original.status], variant: 'subtle' }, () => row.original.status === 'published' ? 'Published' : row.original.status === 'draft' ? 'Draft' : 'Unpublished')
  },
  {
    id: 'rate',
    header: 'Partner rate',
    cell: ({ row }) => {
      const r = row.original
      const amount = formatCedis(r.netRatePesewas ?? r.publicPricePesewas)
      return h('div', { class: 'whitespace-nowrap' }, [
        h('span', amount ?? '—'),
        r.rateIsEstimate && amount ? h(UBadge, { color: 'warning', variant: 'subtle', size: 'sm', class: 'ml-1' }, () => 'Estimate') : null
      ])
    }
  },
  {
    accessorKey: 'guestPricePesewas',
    header: 'Guest price',
    cell: ({ row }) => h('span', { class: 'whitespace-nowrap font-medium' }, row.original.guestPricePesewas == null ? '—' : unitPriceWords(row.original) ?? '—')
  },
  {
    accessorKey: 'saves30',
    header: () => h('span', { title: 'How many times guests tapped the heart on it in the last 30 days' }, 'Saves (30 days)'),
    cell: ({ row }) => h('span', { class: 'tabular-nums' + (row.original.saves30 ? '' : ' text-muted') }, String(row.original.saves30 ?? 0))
  },
  {
    id: 'ready',
    header: 'Ready to publish',
    cell: ({ row }) => {
      const b = row.original.blockers
      if (row.original.status === 'published') return h('span', { class: 'text-sm text-muted' }, 'Live')
      return b.length
        ? h('span', { class: 'text-sm text-muted', title: b.join('\n') }, `${b.length} to do`)
        : h(UBadge, { color: 'success', variant: 'subtle' }, () => 'Ready')
    }
  }
]

// New product
const newOpen = ref(false)
const newForm = reactive({ partnershipId: '' as string, name: '', slug: '', kind: 'experience', priceBasis: 'per_person', bookingMode: 'on_request' })
const slugTouched = ref(false)
watch(() => newForm.name, (n) => {
  if (!slugTouched.value) newForm.slug = n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 58)
})
const supplierItems = computed(() => [
  { label: 'Ourselves (our own stay or service)', value: '' },
  ...(partners.value?.partners ?? []).map(p => ({ label: p.name, value: p.partnershipId }))
])
const KIND_ITEMS = [
  { label: 'Experience', value: 'experience' }, { label: 'Meal', value: 'meal' }, { label: 'Day pass', value: 'day_pass' },
  { label: 'Night\'s stay', value: 'stay_night' }, { label: 'Transfer', value: 'transfer' }, { label: 'Add-on', value: 'add_on' }
]
const BASIS_ITEMS = [
  { label: 'Per person', value: 'per_person' }, { label: 'Per group', value: 'group' }, { label: 'Per car', value: 'car' }, { label: 'Per night', value: 'night' }
]
const MODE_ITEMS = [
  { label: 'Instant', value: 'instant' }, { label: 'On request', value: 'on_request' }, { label: 'By quote', value: 'quote' }
]
const creating = ref(false)
async function createProduct() {
  creating.value = true
  try {
    const res = await $fetch<{ id: string }>(`/api/host/${slug.value}/products`, {
      method: 'POST',
      body: { ...newForm, partnershipId: newForm.partnershipId || null }
    })
    newOpen.value = false
    await navigateTo(`/admin/${slug.value}/catalogue/products/${res.id}`)
  } catch (caught) {
    const e = asApiError(caught)
    toast.add({ title: 'Could not add the product', description: e?.data?.statusMessage ?? e?.message, color: 'error' })
  } finally {
    creating.value = false
  }
}

// New partner (82Brands only: creating an organisation is a platform act, D24)
const partnerOpen = ref(false)
const partnerForm = reactive({ name: '', slug: '', partnerType: 'other' })
const partnerSlugTouched = ref(false)
watch(() => partnerForm.name, (n) => {
  if (!partnerSlugTouched.value) partnerForm.slug = n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48)
})
const TYPE_LABEL = Object.fromEntries(PARTNER_TYPE_ITEMS.map(i => [i.value, i.label]))
async function createPartner() {
  creating.value = true
  try {
    const res = await $fetch<{ partnershipId: string }>(`/api/host/${slug.value}/partners`, { method: 'POST', body: partnerForm })
    partnerOpen.value = false
    await refreshPartners()
    await navigateTo(`/admin/${slug.value}/catalogue/partners/${res.partnershipId}`)
  } catch (caught) {
    const e = asApiError(caught)
    toast.add({ title: 'Could not add the partner', description: e?.data?.statusMessage ?? e?.message, color: 'error' })
  } finally {
    creating.value = false
  }
}

const tabs = computed(() => [
  { label: `Products (${products.value?.products.length ?? 0})`, value: 'products', slot: 'products' as const },
  { label: `Partners (${partners.value?.partners.length ?? 0})`, value: 'partners', slot: 'partners' as const },
  { label: `From partners (${sent.value?.listings.length ?? 0})`, value: 'listings', slot: 'listings' as const },
  { label: toRead.value ? `Ratings (${toRead.value} to read)` : 'Ratings', value: 'ratings', slot: 'ratings' as const }
])
watch(tab, t => navigateTo({ query: { ...route.query, tab: t } }, { replace: true }))
onMounted(() => {
  refreshProducts()
})
</script>

<template>
  <UDashboardPanel id="catalogue">
    <template #header>
      <UDashboardNavbar title="Catalogue">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <UButton v-if="canEdit && tab === 'products'" icon="i-lucide-plus" label="Product" @click="newOpen = true" />
          <UButton v-if="isSysAdmin && tab === 'partners'" icon="i-lucide-plus" label="Partner" @click="partnerOpen = true" />
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <UAlert v-if="productsError" color="error" variant="subtle" title="Could not load the catalogue" :description="productsError.statusMessage || productsError.message" class="mb-4" />
      <p v-else-if="!canEdit" class="text-sm text-muted mb-4">
        You can view the catalogue. Owners and admins of this organisation can change it.
      </p>

      <UTabs v-model="tab" :items="tabs" :content="false" :ui="{ trigger: 'px-1.5 sm:px-3', label: 'text-xs sm:text-sm' }" class="mb-4" />

      <div v-if="tab === 'products'" class="space-y-3">
        <div class="flex flex-wrap gap-2">
          <UInput v-model="search" icon="i-lucide-search" placeholder="Search products or partners" class="w-full sm:w-72" />
          <USelect
            v-model="statusFilter"
            aria-label="Show products"
            :items="[{ label: 'All', value: 'all' }, { label: 'Draft', value: 'draft' }, { label: 'Published', value: 'published' }, { label: 'Unpublished', value: 'unpublished' }]"
            class="w-40"
          />
        </div>
        <UTable :data="shownProducts" :columns="productColumns" class="border border-default rounded-lg" :empty="'No products yet'" />
        <p class="text-xs text-muted">
          Guest price = partner rate plus markup, with Paystack's fee built in (System → Payments), rounded up to the cedi. A product shows to guests only once it is published.
        </p>
      </div>

      <HostListings v-else-if="tab === 'listings'" :slug="slug" @changed="() => { refreshSent(); refreshProducts() }" />

      <HostRatings v-else-if="tab === 'ratings'" :slug="slug" @changed="refreshRated()" />

      <div v-else class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <NuxtLink
          v-for="p in partners?.partners ?? []"
          :key="p.partnershipId"
          :to="`/admin/${slug}/catalogue/partners/${p.partnershipId}`"
          class="block rounded-lg border border-default p-4 hover:bg-elevated"
        >
          <div class="flex items-start justify-between gap-2">
            <div>
              <p class="font-medium text-highlighted">{{ p.name }}</p>
              <p class="text-xs text-muted">{{ TYPE_LABEL[p.partnerType ?? 'other'] ?? 'Partner' }}</p>
            </div>
            <div class="flex flex-col items-end gap-1">
              <UBadge v-if="p.ratesAreEstimates" color="warning" variant="subtle" size="sm">Estimates</UBadge>
              <!-- Licences and checks running out (#136, D167) -->
              <UBadge v-if="p.checksExpired" color="error" variant="subtle" size="sm">{{ p.checksExpired }} check{{ p.checksExpired === 1 ? '' : 's' }} ran out</UBadge>
              <UBadge v-else-if="p.checksExpiring" color="warning" variant="subtle" size="sm">{{ p.checksExpiring }} check{{ p.checksExpiring === 1 ? '' : 's' }} run{{ p.checksExpiring === 1 ? 's' : '' }} out soon</UBadge>
            </div>
          </div>
          <p class="mt-3 text-sm text-muted">
            {{ p.products }} product{{ p.products === 1 ? '' : 's' }}, {{ p.published }} published
          </p>
        </NuxtLink>
        <p v-if="!partners?.partners.length" class="text-sm text-muted">
          No partners yet.
        </p>
      </div>
    </template>
  </UDashboardPanel>

  <UModal v-model:open="newOpen" title="New product" description="It starts as a draft. Add the rate, checks and schedule next.">
    <template #body>
      <form id="new-product" class="space-y-4" @submit.prevent="createProduct">
        <UFormField label="Supplied by">
          <USelect v-model="newForm.partnershipId" :items="supplierItems" class="w-full" />
        </UFormField>
        <UFormField label="Name" required>
          <UInput v-model="newForm.name" class="w-full" placeholder="Island cruise on the Volta" />
        </UFormField>
        <UFormField label="Address" :hint="`/experiences/${newForm.slug || '…'}`">
          <UInput v-model="newForm.slug" class="w-full" @input="slugTouched = true" />
        </UFormField>
        <div class="grid grid-cols-2 gap-3">
          <UFormField label="Kind">
            <USelect v-model="newForm.kind" :items="KIND_ITEMS" class="w-full" />
          </UFormField>
          <UFormField label="Priced">
            <USelect v-model="newForm.priceBasis" :items="BASIS_ITEMS" class="w-full" />
          </UFormField>
        </div>
        <UFormField label="Booking">
          <USelect v-model="newForm.bookingMode" :items="MODE_ITEMS" class="w-full" />
        </UFormField>
      </form>
    </template>
    <template #footer>
      <UButton color="neutral" variant="ghost" label="Cancel" @click="newOpen = false" />
      <UButton type="submit" form="new-product" :loading="creating" :disabled="!newForm.name || !newForm.slug" label="Add product" />
    </template>
  </UModal>

  <UModal v-model:open="partnerOpen" title="New partner" description="Creates the partner's organisation and links it to this host with the launch agreement's terms.">
    <template #body>
      <form id="new-partner" class="space-y-4" @submit.prevent="createPartner">
        <UFormField label="Business name" required>
          <UInput v-model="partnerForm.name" class="w-full" />
        </UFormField>
        <UFormField label="Address" :hint="`/partners/${partnerForm.slug || '…'}`">
          <UInput v-model="partnerForm.slug" class="w-full" @input="partnerSlugTouched = true" />
        </UFormField>
        <UFormField label="Type">
          <USelect v-model="partnerForm.partnerType" :items="PARTNER_TYPE_ITEMS" class="w-full" />
        </UFormField>
      </form>
    </template>
    <template #footer>
      <UButton color="neutral" variant="ghost" label="Cancel" @click="partnerOpen = false" />
      <UButton type="submit" form="new-partner" :loading="creating" :disabled="!partnerForm.name || !partnerForm.slug" label="Add partner" />
    </template>
  </UModal>
</template>
