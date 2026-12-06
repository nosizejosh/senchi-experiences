<script setup lang="ts">
/** What's new in the back office (#333, D93) */
</script>

<template>
  <UDashboardPanel id="whats-new" :ui="{ body: 'flex-1 overflow-y-auto' }">
    <template #header>
      <UDashboardNavbar title="What's new">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <UContainer>
        <ManualWhatsNewView />
      </UContainer>
    </template>
  </UDashboardPanel>
</template>
