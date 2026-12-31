<script setup lang="ts">
/** Your gate (#1307, D484): the partner pins where guests meet it, on a phone at the gate, and has one link to send. docs/manual/23-partners.md */
import type { PinPage } from '../../../../../server/utils/pinPage'

const slug = computed(() => useRoute().params.tenant_slug as string)
const at = computed(() => `/api/partner/${slug.value}/gate`)
interface Mine { canEdit: boolean, page: PinPage }
const { data, error } = await useFetch<Mine>(at)
async function send(what: { form: FormData } | { landmark: { lat: number, lng: number, within: number } }) {
  data.value = 'form' in what
    ? await $fetch<Mine>(at.value, { method: 'POST', body: what.form })
    : await $fetch<Mine>(`${at.value}/landmark`, { method: 'POST', body: { pin: what.landmark } })
}
</script>

<template>
  <UDashboardPanel id="partner-gate">
    <template #header>
      <UDashboardNavbar title="Your gate">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" title="Could not load your gate" :description="error.statusMessage || error.message" />
      <GatePin v-else-if="data" :page="data.page" :send="send" :can-edit="data.canEdit" :level="2" />
    </template>
  </UDashboardPanel>
</template>
