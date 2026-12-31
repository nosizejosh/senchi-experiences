<script setup lang="ts">
/**
 * System → Hosts' payouts (#730, D328): what 82Brands owes each host for its
 * own stays and experiences, and where it pays them. Only sys-admins (the
 * server's System guard refuses everyone else, D27). A host's own Payouts page
 * shows it the same, to read. docs/manual/18-payouts.md#paying-a-host
 */
import { staffCedis } from '../../../../../shared/utils/staff'

interface Host { id: string, name: string, slug: string, on: boolean, accountSet: boolean, payouts: number, leftPesewas: number, waiting: number }
const { data, error, refresh } = await useFetch<{ on: boolean, hosts: Host[] }>('/api/admin/host-payouts')
const chosen = ref<string>()
const host = computed(() => data.value?.hosts.find(h => h.slug === chosen.value))
const says = (h: Host) => !h.on ? 'Paid another way' : [h.payouts ? staffCedis(h.leftPesewas) : 'Nothing owed', ...(h.waiting ? [`${h.waiting} waiting`] : []), ...(h.accountSet ? [] : ['no payout account yet'])].join(' · ')
</script>

<template>
  <div class="space-y-4 p-4 pb-16">
    <div class="space-y-1">
      <h1 class="text-xl font-semibold text-highlighted">Hosts' payouts</h1>
      <p class="max-w-3xl text-sm text-muted">
        What 82Brands owes each host for its own stays and experiences: its price for each stop, less the taxes in it and what 82Brands charges, once the guest has paid in full and the day is over. Partners are paid on each host's own Payouts page.
      </p>
    </div>
    <p v-if="error" class="text-sm text-error">Could not load the hosts. Reload the page to try again.</p>
    <template v-else-if="data">
      <UAlert v-if="!data.on" color="neutral" variant="subtle" icon="i-lucide-hand-coins" title="Payouts are switched off" description="Hosts aren't paid from the list until NUXT_PAYOUTS_ENABLED is true. Until then, pay each host as you agreed with it, by hand, with Paying hosts set to Off for it. Once payouts are on, switch each host on: only stops over from that day join, so nothing is paid twice." />
      <ul class="divide-y divide-default rounded-lg border border-default" aria-label="Hosts">
        <li v-for="h in data.hosts" :key="h.id" class="flex flex-wrap items-center justify-between gap-2 p-3">
          <span class="min-w-0"><span class="font-medium text-highlighted">{{ h.name }}</span> <span class="block text-sm text-muted sm:inline">{{ data.on ? says(h) : h.on ? 'Still switched on: set it to Off before you pay it by hand' : '' }}</span></span>
          <UButton :label="chosen === h.slug ? 'Close' : 'Open'" :aria-label="`${chosen === h.slug ? 'Close' : 'Open'} ${h.name}`" size="sm" color="neutral" variant="outline" @click="chosen = chosen === h.slug ? undefined : h.slug" />
        </li>
        <li v-if="!data.hosts.length" class="p-3 text-sm text-muted">No hosts yet.</li>
      </ul>
      <section v-if="host" :key="host.slug" class="rounded-lg border border-default p-4" :aria-label="host.name">
        <h2 class="mb-3 text-base font-semibold text-highlighted">{{ host.name }}</h2>
        <PayoutsBoard :slug="host.slug" own @changed="refresh" />
      </section>
      <!-- What every host has, until one has its own above -->
      <AdminRuleSettings group="host-pay" @saved="refresh" />
      <!-- What 82Brands charges each (#731, D329): nothing until a value is set -->
      <AdminRuleSettings group="host-charge" @saved="refresh" />
    </template>
  </div>
</template>
