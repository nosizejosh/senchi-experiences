<script setup lang="ts">
/**
 * System → AI desks (#1093, D435): every desk that may ask an AI model, with
 * its switch, the month against its cap, its tools and how far each may go,
 * its instructions' versions, the last calls the gateway refused, and what
 * waits for a person. The guests' desk and Help keep their settings in System
 * → Concierge. Sys-admins only (server middleware refuses everyone else, D27;
 * the API checks again).
 */
import type { AiDeskView } from '../../../../components/admin/AdminAiDesk.vue'

interface Answer {
  model: { provider: string, model: string, keySet: boolean, standIn: boolean }
  month: string
  desks: AiDeskView[]
}
const { data, refresh, pending, error } = await useFetch<Answer>('/api/admin/ai-desks', { key: 'admin-ai-desks' })
const monthName = computed(() => data.value ? new Date(`${data.value.month}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' }) : '')
const waiting = computed(() => (data.value?.desks ?? []).reduce((n, d) => n + d.waiting, 0))
</script>

<template>
  <div class="space-y-6 p-4">
    <div class="flex items-start justify-between gap-4">
      <div class="space-y-1">
        <div class="flex flex-wrap items-center gap-2">
          <h1 class="text-xl font-semibold text-highlighted">AI desks</h1>
          <UBadge v-if="waiting" color="warning" variant="subtle" :label="`${waiting} ${waiting === 1 ? 'task waits' : 'tasks wait'} for a person`" />
        </div>
        <p class="max-w-3xl text-sm text-muted">
          Every AI call on the site goes through one door, for one of these desks. A desk drafts, checks and answers: it has no tool that moves money, sends a message, publishes or deletes. Paid from 82Brands profit.
        </p>
      </div>
      <UButton icon="i-lucide-refresh-cw" variant="ghost" :loading="pending" aria-label="Refresh" @click="refresh()" />
    </div>

    <UAlert v-if="error" color="error" variant="subtle" title="The desks didn't load" :description="error.statusMessage || 'Try again in a moment.'" />

    <template v-else-if="data">
      <p class="text-sm">
        <b>{{ data.model.provider }}</b> · <span class="font-mono">{{ data.model.model }}</span> · key {{ data.model.keySet ? 'set' : 'not set' }}<template v-if="data.model.standIn"> · <b>stand-in model (tests)</b></template>
      </p>
      <AdminAiDesk v-for="d in data.desks" :key="d.id" :desk="d" :month-name="monthName" @changed="refresh()" />
    </template>
  </div>
</template>
