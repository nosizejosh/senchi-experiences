<script setup lang="ts">
/**
 * To answer (#64, D169): the partner Home for an organisation that is a host
 * and a partner too (a partner-only organisation sees it as its Home).
 * docs/manual/23-partners.md
 */
const route = useRoute()
const slug = computed(() => route.params.tenant_slug as string)
</script>

<template>
  <UDashboardPanel id="partner-home">
    <template #header>
      <UDashboardNavbar title="To answer">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <PartnerHome :slug="slug" />
    </template>
  </UDashboardPanel>
</template>
