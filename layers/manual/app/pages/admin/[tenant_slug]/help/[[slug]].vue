<script setup lang="ts">
/**
 * Help in the back office (#332, D91): the manual pages this person may read
 * (D92). `?for=<route>` comes from the "?" on each page.
 */
const route = useRoute()
const tenant = computed(() => route.params.tenant_slug as string)
const slug = computed(() => (route.params.slug as string | undefined) || undefined)
</script>

<template>
  <UDashboardPanel id="help" :ui="{ body: 'flex-1 overflow-y-auto' }">
    <template #header>
      <UDashboardNavbar title="Help">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <UContainer>
        <ManualView :key="`${slug}|${route.query.for ?? ''}`" :base="`/admin/${tenant}/help`" :slug="slug" />
      </UContainer>
    </template>
  </UDashboardPanel>
</template>
