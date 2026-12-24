<script setup lang="ts">
/**
 * Treasure trails (#128), the partner's side: its products, and the trail it
 * writes for one. It saves drafts; the host publishes.
 * docs/manual/33-treasure-trails.md
 */
const route = useRoute()
const slug = computed(() => route.params.tenant_slug as string)
const product = computed(() => typeof route.query.product === 'string' ? route.query.product : '')
const { data, error, refresh } = await useFetch<{ products: { id: string, name: string, host: string, treasures: number, live: boolean, changed: boolean }[], canEdit: boolean }>(() => `/api/partner/${slug.value}/trails`)
watch(product, (p) => { if (!p) refresh() })
const stands = (p: { treasures: number, live: boolean, changed: boolean }) =>
  !p.treasures && !p.live ? 'No trail yet' : p.live ? p.changed ? 'Guests see it; your draft is different' : 'Guests see it' : `Draft, ${p.treasures} ${p.treasures === 1 ? 'treasure' : 'treasures'}`
</script>

<template>
  <UDashboardPanel id="partner-trails">
    <template #header>
      <UDashboardNavbar title="Treasure trails">
        <template #leading>
          <UButton v-if="product" icon="i-lucide-arrow-left" color="neutral" variant="ghost" :to="{ query: {} }" aria-label="All your trails" />
          <UDashboardSidebarCollapse v-else />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <AdminTrailEditor v-if="product" :key="product" :slug="slug" :product-id="product" side="partner" />
      <div v-else class="flex max-w-2xl flex-col gap-4">
        <p class="text-sm text-muted">Pin your stories, viewpoints and offers along a walk or a boat trip. Guests find them on their phones as they go.</p>
        <UAlert v-if="error" color="error" variant="subtle" title="Could not load your trails" :description="error.statusMessage || error.message" />
        <p v-else-if="data && !data.products.length" class="text-sm text-muted">Nothing here can carry a trail yet. It needs an experience, a day pass or a stay that a host lists for you.</p>
        <ULink v-for="p in data?.products ?? []" :key="p.id" :to="{ query: { product: p.id } }" class="flex flex-col gap-1 rounded-xl border border-default bg-elevated p-4">
          <b class="text-highlighted">{{ p.name }}</b>
          <span class="text-sm text-muted">{{ p.host }} · {{ stands(p) }}</span>
        </ULink>
      </div>
    </template>
  </UDashboardPanel>
</template>
