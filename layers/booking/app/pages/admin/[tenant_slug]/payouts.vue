<script setup lang="ts">
/**
 * Payouts (#46, D124): what the host's partners and affiliates are owed, and
 * what 82Brands owes the host for its own stops (#730, D328).
 * docs/manual/18-payouts.md
 */
const route = useRoute()
const slug = computed(() => route.params.tenant_slug as string)
</script>

<template>
  <UDashboardPanel id="payouts">
    <template #header>
      <UDashboardNavbar title="Payouts">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <PayoutsBoard :slug="slug" />
    </template>
  </UDashboardPanel>
</template>
