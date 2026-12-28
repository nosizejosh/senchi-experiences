<script setup lang="ts">
/** System → Activity: AI assistants' calls to the public API and the MCP server, a number a day (#1036, D426). What they do (a hold, a booking) is on the lines; what they only read is counted here */
const { data } = await useFetch<{ days: Array<{ day: string, api: number, mcp: number, assistants: string }> }>('/api/admin/activity/agents')
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Accra' })
</script>

<template>
  <section class="rounded-lg border border-default p-4" aria-labelledby="agent-calls">
    <h2 id="agent-calls" class="font-semibold text-highlighted">AI assistants, day by day</h2>
    <p class="mt-1 max-w-3xl text-sm text-muted">How often anyone called the public API and the MCP server in the last two weeks. Only a number: what they read is public. A booking an assistant holds is a line of its own.</p>
    <p v-if="!data?.days.length" class="mt-3 text-sm text-muted">No calls yet.</p>
    <div v-else class="mt-3 overflow-x-auto" tabindex="0" role="region" aria-labelledby="agent-calls">
      <table class="w-full max-w-2xl text-sm">
        <thead class="text-left text-muted"><tr><th scope="col" class="py-1.5 pr-4 font-medium">Day</th><th scope="col" class="py-1.5 pr-4 text-right font-medium">API</th><th scope="col" class="py-1.5 pr-4 text-right font-medium">MCP</th><th scope="col" class="py-1.5 font-medium">Said who they were</th></tr></thead>
        <tbody class="divide-y divide-default border-t border-default">
          <tr v-for="d in data.days" :key="d.day"><td class="py-1.5 pr-4 whitespace-nowrap">{{ day(d.day) }}</td><td class="py-1.5 pr-4 text-right tabular-nums">{{ d.api.toLocaleString('en-GB') }}</td><td class="py-1.5 pr-4 text-right tabular-nums">{{ d.mcp.toLocaleString('en-GB') }}</td><td class="py-1.5 break-words">{{ d.assistants || '—' }}</td></tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
