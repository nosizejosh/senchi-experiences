<script setup lang="ts">
/** What went wrong (#1113, D476): every open incident, and those of the last 90 days. docs/manual/82-trip-days.md */
import type { IncidentLine } from '../../../../../../shared/utils/incidentView'

const route = useRoute()
const { data, error } = await useFetch<{ days: number, within: number, incidents: IncidentLine[] }>('/api/trip-days/incidents')
</script>

<template>
  <UDashboardPanel id="trip-incidents">
    <template #header>
      <UDashboardNavbar title="What went wrong">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <UButton icon="i-lucide-arrow-left" label="Trip days" color="neutral" variant="ghost" :to="`/admin/${route.params.tenant_slug}/trip-days`" />
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <div class="flex w-full max-w-3xl flex-col gap-3">
        <UAlert v-if="error" color="error" variant="subtle" title="Could not load them" :description="error.statusMessage || error.message" />
        <template v-else-if="data">
          <p v-if="!data.incidents.length" class="rounded-xl border border-dashed border-default p-6 text-sm text-muted">Nothing has gone wrong in the last {{ data.days }} days. On the board, <b>Something's wrong</b> beside a stop starts one.</p>
          <IncidentRow v-for="i in data.incidents" :key="i.id" :incident="i" :within="data.within" />
        </template>
      </div>
    </template>
  </UDashboardPanel>
</template>
