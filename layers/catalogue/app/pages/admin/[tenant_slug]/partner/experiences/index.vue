<script setup lang="ts">
/**
 * Your experiences (#138, D292): a guide, cook or maker's own listings and
 * the products their host sells. Written here, read by the host, on sale only
 * once the host publishes it. docs/manual/34-your-experiences.md
 */
import { LISTING_WORDS, type ListingKind, type ListingStatus } from '../../../../../../shared/utils/partnerListing'
import { fetchProblem } from '../../../../../../../booking/shared/utils/staff'

interface Data {
  canEdit: boolean
  hosts: { partnershipId: string, name: string }[]
  products: { id: string, name: string, status: 'draft' | 'published' | 'unpublished', host: string, canChange: boolean, openChange: string | null }[]
  listings: { id: string, kind: ListingKind, status: ListingStatus, name: string, host: string | null }[]
}

const slug = computed(() => String(useRoute().params.tenant_slug))
const { data, error } = await useFetch<Data>(() => `/api/partner/${slug.value}/listings`)
const PRODUCT_WORDS = { published: { label: 'On sale', color: 'success' }, draft: { label: 'Getting ready', color: 'neutral' }, unpublished: { label: 'Off sale', color: 'warning' } } as const
const severalHosts = computed(() => (data.value?.hosts.length ?? 0) > 1)

const busy = ref('')
const problem = ref('')
async function start(body: { partnershipId: string } | { productId: string }) {
  busy.value = Object.values(body)[0]!
  problem.value = ''
  try {
    const { id } = await $fetch<{ id: string }>(`/api/partner/${slug.value}/listings`, { method: 'POST', body })
    await navigateTo(`/admin/${slug.value}/partner/experiences/${id}`)
  }
  catch (e) {
    problem.value = fetchProblem(e).message
  }
  finally {
    busy.value = ''
  }
}
const hostItems = computed(() => (data.value?.hosts ?? []).map(h => ({ label: h.name, onSelect: () => start({ partnershipId: h.partnershipId }) })))
</script>

<template>
  <UDashboardPanel id="partner-experiences">
    <template #header>
      <UDashboardNavbar title="Your experiences">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <div class="flex max-w-xl flex-col gap-6">
        <UAlert v-if="error" color="error" variant="subtle" title="Could not load your experiences" description="Reload the page to try again." />
        <template v-else-if="data">
          <section class="flex flex-col items-start gap-3">
            <p class="text-sm text-muted">
              Write what you offer and your price. Your host reads it, tries it with you, then puts it on sale.
            </p>
            <template v-if="data.canEdit && data.hosts.length">
              <UDropdownMenu v-if="severalHosts" :items="hostItems">
                <UButton icon="i-lucide-plus" label="Write a new one" trailing-icon="i-lucide-chevron-down" :loading="!!busy" />
              </UDropdownMenu>
              <UButton v-else icon="i-lucide-plus" label="Write a new one" :loading="busy === data.hosts[0]!.partnershipId" @click="start({ partnershipId: data.hosts[0]!.partnershipId })" />
            </template>
            <p v-else-if="!data.hosts.length" class="text-sm">
              You have no agreement in force with a host. Ask 82Brands.
            </p>
            <p v-if="problem" class="text-sm text-error" role="alert">
              {{ problem }}
            </p>
          </section>

          <section v-if="data.listings.length" class="flex flex-col gap-2" aria-labelledby="writing">
            <h2 id="writing" class="text-xs font-bold uppercase tracking-wide text-muted">
              What you're writing
            </h2>
            <NuxtLink v-for="l in data.listings" :key="l.id" :to="`/admin/${slug}/partner/experiences/${l.id}`" class="flex items-center justify-between gap-3 rounded-xl border border-default bg-elevated p-4">
              <span class="min-w-0"><b class="block break-words">{{ l.name }}</b><span class="text-sm text-muted">{{ l.kind === 'new' ? 'New' : 'A change to one on your list' }}<template v-if="severalHosts && l.host">, for {{ l.host }}</template></span></span>
              <UBadge :color="LISTING_WORDS[l.status].color" variant="subtle" class="shrink-0" :label="LISTING_WORDS[l.status].label" />
            </NuxtLink>
          </section>

          <section v-if="data.products.length" class="flex flex-col gap-2" aria-labelledby="on-list">
            <h2 id="on-list" class="text-xs font-bold uppercase tracking-wide text-muted">
              With your host
            </h2>
            <div v-for="p in data.products" :key="p.id" class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-default p-4">
              <span class="min-w-0">
                <b class="block break-words">{{ p.name }}</b>
                <UBadge :color="PRODUCT_WORDS[p.status].color" variant="subtle" size="sm" :label="PRODUCT_WORDS[p.status].label" />
                <span v-if="severalHosts" class="ml-2 text-sm text-muted">{{ p.host }}</span>
              </span>
              <span class="flex flex-wrap gap-2">
                <UButton v-if="p.canChange" :to="`/admin/${slug}/partner/experiences/days/${p.id}`" label="Days and times" color="neutral" variant="outline" :aria-label="`Days and times: ${p.name}`" />
                <UButton v-if="p.openChange" :to="`/admin/${slug}/partner/experiences/${p.openChange}`" label="Open your change" color="neutral" variant="ghost" :aria-label="`Open your change: ${p.name}`" />
                <UButton v-else-if="p.canChange && data.canEdit" label="Change it" color="neutral" variant="outline" :aria-label="`Change it: ${p.name}`" :loading="busy === p.id" @click="start({ productId: p.id })" />
              </span>
            </div>
          </section>
        </template>
      </div>
    </template>
  </UDashboardPanel>
</template>
