<script setup lang="ts">
/**
 * System → Channel cost (#1097, D501, D502): what winning a booking costs on
 * each channel for each product, against rule R8's share of what a booking of
 * that product leaves us; the log of campaigns, which rule R9 guards; and
 * Meta, once it is connected. Off until switched on. Sys-admins only (server
 * middleware and the API both check). docs/manual/90-channel-cost.md
 */
import type { ChannelCostPage } from '../../../../../server/utils/channelCost'

const { data, error, refresh, pending } = await useFetch<ChannelCostPage>('/api/admin/channel-cost', { key: 'admin-channel-cost' })
const route = useRoute()
const system = computed(() => `/admin/${route.params.tenant_slug}/system`)
const said = ref('')
const problem = ref('')
const reading = ref(false)
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const cedis = (n: number) => `GH₵${(n / 100).toLocaleString('en-GB', { maximumFractionDigits: 0 })}`

async function changed(words: string) {
  said.value = words
  problem.value = ''
  await refresh()
}
async function readNow() {
  reading.value = true
  problem.value = said.value = ''
  try {
    await $fetch('/api/admin/channel-cost/read', { method: 'POST' })
    said.value = 'Asking Meta. Refresh in a minute to see what it said.'
  }
  catch (e) { problem.value = asApiError(e)?.data?.statusMessage ?? 'That didn\'t work. Try again in a moment.' }
  finally { reading.value = false }
}
</script>

<template>
  <div class="space-y-6 p-4 pb-16 sm:p-6">
    <div class="flex items-start justify-between gap-4">
      <div class="space-y-1">
        <h1 class="text-xl font-semibold text-highlighted">Channel cost</h1>
        <p class="max-w-3xl text-sm text-muted">What winning a booking costs, by channel and product, against the most it may: a share of what a booking of that product leaves us.</p>
      </div>
      <UButton icon="i-lucide-refresh-cw" variant="ghost" :loading="pending" aria-label="Refresh" @click="refresh()" />
    </div>
    <UAlert v-if="error" color="error" variant="subtle" title="This didn't load" :description="asApiError(error)?.data?.statusMessage ?? 'Try again in a moment.'" />

    <template v-else-if="data">
      <p v-if="said" role="status" class="text-sm font-medium text-success">{{ said }}</p>
      <UAlert v-if="problem" color="error" variant="subtle" role="alert" :description="problem" />
      <UAlert v-if="!data.on" color="neutral" variant="subtle" title="Channel cost is off" description="No campaign can be logged and nothing is read from Meta. Switch it on below." data-off />

      <template v-else>
        <section class="space-y-2" aria-labelledby="by-product">
          <h2 id="by-product" class="font-semibold text-highlighted">By channel and product</h2>
          <p class="text-sm text-muted">From {{ day(data.from) }} to {{ day(data.day) }}. A booking counts for the campaign whose link brought the guest.</p>
          <p v-if="!data.products.length" class="text-sm text-muted">No campaign is logged yet.</p>
          <ul v-else class="divide-y divide-default rounded-lg border border-default">
            <li v-for="p in data.products" :key="`${p.channel} ${p.product}`" class="space-y-3 p-4" :data-pair="p.channel">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <h3 class="min-w-0 break-words font-medium text-highlighted">{{ p.product }} on {{ p.channel }}<span v-if="p.campaigns > 1" class="font-normal text-muted"> · {{ p.campaigns }} campaigns</span></h3>
                <ChannelCostState :state="p.state" />
              </div>
              <ChannelCostFigures :cost="p" :max-percent="data.maxPercent" :least-bookings="data.leastBookings" />
            </li>
          </ul>
        </section>

        <section v-if="data.notLogged.length" class="space-y-1 rounded-lg border border-warning/50 bg-warning/10 p-4 text-sm" aria-labelledby="not-logged" data-not-logged>
          <h2 id="not-logged" class="font-semibold text-highlighted">Spent on ads nobody logged</h2>
          <p>Nobody has said what these sell, so they are held against no product and rule R9 never saw them.</p>
          <ul class="list-disc pl-5"><li v-for="n in data.notLogged" :key="`${n.channel} ${n.campaign}`">{{ n.campaign ? `${n.campaign} on ${n.channel}` : `${n.channel}, with no campaign named` }}: {{ cedis(n.spentPesewas) }}<template v-if="n.campaign">, {{ n.won }} {{ n.won === 1 ? 'booking' : 'bookings' }}</template></li></ul>
        </section>

        <section class="space-y-2" aria-labelledby="running">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 id="running" class="font-semibold text-highlighted">Running</h2>
            <UButton v-if="data.meta.connected" label="Read Meta now" icon="i-lucide-download" size="sm" color="neutral" variant="outline" :loading="reading" @click="readNow" />
          </div>
          <p v-if="!data.running.length" class="text-sm text-muted">No campaign is running.</p>
          <ul v-else class="divide-y divide-default rounded-lg border border-default">
            <ChannelCostCampaign v-for="c in data.running" :key="c.id" :c="c" :page="data" @changed="changed" />
          </ul>
          <p class="text-sm text-muted">Spend that nobody reads from Meta is entered in <NuxtLink :to="`${system}/costs`" class="underline">Costs and cash</NuxtLink>. What happens at {{ data.days }} days over is the R8 playbook, in <NuxtLink :to="`${system}/rules`" class="underline">Rules</NuxtLink>.</p>
        </section>

        <ChannelCostLog :page="data" @changed="changed" />

        <p class="text-sm" data-meta>
          <template v-if="data.meta.connected"><b class="font-medium text-highlighted">Meta is connected.</b> Each morning the app reads what the ad sets named here spent.</template>
          <template v-else><b class="font-medium text-highlighted">Meta isn't connected.</b> Everything here works on what is typed, and the app only suggests a pause. To connect it, set {{ data.meta.missing.join(' and ') }} in Railway.</template>
        </p>

        <details v-if="data.ended.length" class="text-sm">
          <summary class="cursor-pointer text-muted">Ended ({{ data.ended.length }} latest)</summary>
          <ul class="mt-2 divide-y divide-default rounded-lg border border-default">
            <li v-for="c in data.ended" :key="c.id" class="p-3"><span class="font-medium text-highlighted">{{ c.campaign }} on {{ c.channel }}</span> <span class="block text-muted">For {{ c.product }}, {{ day(c.startedOn) }} to {{ day(c.endedOn!) }}</span></li>
          </ul>
        </details>
      </template>

      <AdminRuleSettings group="channel-cost" @saved="refresh" />
    </template>
  </div>
</template>
