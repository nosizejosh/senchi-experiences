<script setup lang="ts">
/** Catalogue → a product → Treasure trail (#128): the host writes, reads the partner's draft, and publishes. docs/manual/38-treasure-trails.md */
const route = useRoute()
const slug = computed(() => route.params.tenant_slug as string)
const id = computed(() => route.params.id as string)
</script>

<template>
  <UDashboardPanel id="catalogue-trail">
    <template #header>
      <UDashboardNavbar title="Treasure trail">
        <template #leading>
          <UButton icon="i-lucide-arrow-left" color="neutral" variant="ghost" :to="`/admin/${slug}/catalogue/products/${id}`" aria-label="Back to the product" />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <AdminTrailEditor :slug="slug" :product-id="id" side="host" />
    </template>
  </UDashboardPanel>
</template>
