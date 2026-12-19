<script setup lang="ts">
/**
 * System → AI and agents (#122, D113): by month, the visits AI assistants
 * sent, the calls they made to the public API, and the bookings they made or
 * sent. Counts and booked totals only. Sys-admins only (server middleware
 * refuses everyone else, D27; the API checks again).
 */
interface Report {
  months: string[]
  names: Record<string, string>
  visits: Array<{ month: string, who: string, count: number }>
  calls: Array<{ month: string, kind: string, who: string, count: number }>
  bookings: Array<{ way: 'made' | 'sent', who: string, month: string, bookings: number, booked: number, bookedPesewas: number }>
}

const { data, pending, refresh, error } = await useFetch<Report>('/api/admin/ai-traffic', { query: { months: 6 } })

const monthLabel = (m: string) => new Date(`${m}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' })
const name = (who: string) => data.value?.names[who] ?? who
const cedis = (p: number) => formatCedis(p) ?? 'GH₵0'

/** One row per assistant, a cell per month, then the total */
function grid<T extends { month: string, who: string }>(rows: T[], value: (r: T) => number) {
  const months = data.value?.months ?? []
  const whos = [...new Set(rows.map(r => r.who))].sort((a, b) => name(a).localeCompare(name(b)))
  return whos.map((who) => {
    const cells = months.map(m => rows.filter(r => r.who === who && r.month === m).reduce((n, r) => n + value(r), 0))
    return { who, cells, total: cells.reduce((a, b) => a + b, 0) }
  })
}
const visits = computed(() => grid(data.value?.visits ?? [], r => r.count))
const calls = computed(() => grid(data.value?.calls ?? [], r => r.count))
const made = computed(() => (data.value?.bookings ?? []).filter(b => b.way === 'made'))
const sent = computed(() => (data.value?.bookings ?? []).filter(b => b.way === 'sent'))
const bookingGrid = (rows: Report['bookings']) => ({
  bookings: grid(rows, r => r.bookings),
  booked: grid(rows, r => r.booked),
  value: grid(rows, r => r.bookedPesewas)
})
const madeGrid = computed(() => bookingGrid(made.value))
const sentGrid = computed(() => bookingGrid(sent.value))
</script>

<template>
  <div class="p-4 space-y-6">
    <div class="flex items-start justify-between gap-4">
      <div class="space-y-1">
        <h1 class="text-xl font-semibold text-highlighted">AI and agents</h1>
        <p class="text-sm text-muted max-w-3xl">
          What AI assistants bring, by month: guests they send to the site, calls they make to the public API, and bookings they make or send. Counts and totals only; no names, contacts or addresses.
        </p>
      </div>
      <UButton icon="i-lucide-refresh-cw" variant="ghost" :loading="pending" aria-label="Refresh" @click="refresh()" />
    </div>

    <UAlert v-if="error" color="error" variant="subtle" title="The figures didn't load" :description="error.statusMessage || 'Try again in a moment.'" />

    <template v-else-if="data">
      <UCard>
        <template #header>
          <h2 class="font-semibold">Visits from assistants</h2>
          <p class="text-sm text-muted">A guest's first page in a tab, when the link came from an assistant (its tag, or the page before). Guests' browsers report these, so they are a guide, not an audit: some assistants hide where a click came from.</p>
        </template>
        <p v-if="!visits.length" class="text-sm text-muted">None yet.</p>
        <div v-else class="overflow-x-auto" tabindex="0" role="region" aria-label="Table, scrolls sideways">
          <table class="w-full text-sm tabular-nums">
            <thead>
              <tr class="text-left text-muted">
                <th scope="col" class="py-1.5 pr-4 font-medium">Assistant</th>
                <th v-for="m in data.months" :key="m" scope="col" class="py-1.5 px-2 text-right font-medium">{{ monthLabel(m) }}</th>
                <th scope="col" class="py-1.5 pl-2 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in visits" :key="r.who" class="border-t border-default">
                <th scope="row" class="py-1.5 pr-4 text-left font-normal">{{ name(r.who) }}</th>
                <td v-for="(c, i) in r.cells" :key="i" class="py-1.5 px-2 text-right">{{ c }}</td>
                <td class="py-1.5 pl-2 text-right font-semibold">{{ r.total }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <UCard>
        <template #header>
          <h2 class="font-semibold">Calls to the public API</h2>
          <p class="text-sm text-muted">Every call to /api/v1, and each tool an assistant uses through the MCP server (/mcp), by the assistant its user agent names (fetches a person asked for, and its search). "AI training crawlers" gather pages to train models; "Other or unnamed" is every other caller, scripts and Copilot (which fetches as Bing) included. An assistant checking a booking's status counts each time it asks.</p>
        </template>
        <p v-if="!calls.length" class="text-sm text-muted">None yet.</p>
        <div v-else class="overflow-x-auto" tabindex="0" role="region" aria-label="Table, scrolls sideways">
          <table class="w-full text-sm tabular-nums">
            <thead>
              <tr class="text-left text-muted">
                <th scope="col" class="py-1.5 pr-4 font-medium">Caller</th>
                <th v-for="m in data.months" :key="m" scope="col" class="py-1.5 px-2 text-right font-medium">{{ monthLabel(m) }}</th>
                <th scope="col" class="py-1.5 pl-2 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in calls" :key="r.who" class="border-t border-default">
                <th scope="row" class="py-1.5 pr-4 text-left font-normal">{{ name(r.who) }}</th>
                <td v-for="(c, i) in r.cells" :key="i" class="py-1.5 px-2 text-right">{{ c }}</td>
                <td class="py-1.5 pl-2 text-right font-semibold">{{ r.total }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <UCard v-for="block in [{ key: 'made', title: 'Bookings assistants made', note: 'Made through the public API for a person, who then agrees and pays on the booking page.', g: madeGrid }, { key: 'sent', title: 'Bookings from assistants\' links', note: 'A guest arrived from an assistant in the 30 days before booking and booked on the site.', g: sentGrid }]" :key="block.key">
        <template #header>
          <h2 class="font-semibold">{{ block.title }}</h2>
          <p class="text-sm text-muted">{{ block.note }} Booked means paid at least the deposit and not cancelled or refunded.</p>
        </template>
        <p v-if="!block.g.bookings.length" class="text-sm text-muted">None yet.</p>
        <div v-else class="overflow-x-auto" tabindex="0" role="region" aria-label="Table, scrolls sideways">
          <table class="w-full text-sm tabular-nums">
            <thead>
              <tr class="text-left text-muted">
                <th scope="col" class="py-1.5 pr-4 font-medium">Assistant</th>
                <th scope="col" class="py-1.5 pr-4 font-medium">&nbsp;</th>
                <th v-for="m in data.months" :key="m" scope="col" class="py-1.5 px-2 text-right font-medium">{{ monthLabel(m) }}</th>
                <th scope="col" class="py-1.5 pl-2 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="(r, i) in block.g.bookings" :key="r.who">
                <tr class="border-t border-default">
                  <th scope="rowgroup" rowspan="3" class="py-1.5 pr-4 text-left align-top font-normal">{{ name(r.who) }}</th>
                  <td class="py-1.5 pr-4 text-muted">Bookings</td>
                  <td v-for="(c, j) in r.cells" :key="j" class="py-1.5 px-2 text-right">{{ c }}</td>
                  <td class="py-1.5 pl-2 text-right font-semibold">{{ r.total }}</td>
                </tr>
                <tr>
                  <td class="py-1 pr-4 text-muted">Booked</td>
                  <td v-for="(c, j) in block.g.booked[i]!.cells" :key="j" class="py-1 px-2 text-right">{{ c }}</td>
                  <td class="py-1 pl-2 text-right font-semibold">{{ block.g.booked[i]!.total }}</td>
                </tr>
                <tr>
                  <td class="py-1 pr-4 text-muted">Booked value</td>
                  <td v-for="(c, j) in block.g.value[i]!.cells" :key="j" class="py-1 px-2 text-right">{{ cedis(c) }}</td>
                  <td class="py-1 pl-2 text-right font-semibold">{{ cedis(block.g.value[i]!.total) }}</td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
      </UCard>
    </template>
  </div>
</template>
