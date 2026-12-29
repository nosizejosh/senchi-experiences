<script setup lang="ts">
/** The bookings, stops or entries one figure was worked out from, each a way to it (#1088) */
import type { Behind } from '../../server/utils/controlRoomBehind'

const props = defineProps<{ measure: string, part: string, day: string | null }>()
const { data, error, status } = useFetch<Behind>('/api/admin/control-room/behind', { query: computed(() => ({ measure: props.measure, part: props.part, day: props.day ?? undefined })), key: `behind-${props.measure}-${props.part}-${props.day}`, server: false })
const cedis = (p: number) => `GH₵${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 2 })}`
const dayWords = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
</script>

<template>
  <div class="space-y-4 text-sm" :data-behind="`${measure} ${part}`">
    <p v-if="error" class="text-error" role="alert">This didn't load: {{ error.statusMessage || 'try again in a moment.' }}</p>
    <p v-else-if="!data" class="text-muted" :aria-busy="status === 'pending'">Loading…</p>
    <template v-else>
      <p v-if="data.from && data.to" class="text-muted">{{ data.from === data.to ? dayWords(data.from) : `${dayWords(data.from)} to ${dayWords(data.to)}` }}</p>
      <p v-if="data.note" class="text-muted">{{ data.note }}</p>
      <section v-for="s in data.sections" :key="s.title" class="space-y-2" :aria-label="s.title">
        <h4 class="font-medium text-highlighted">{{ s.title }} ({{ s.all }})</h4>
        <p v-if="s.all && s.sums.length" class="text-muted"><template v-for="(x, i) in s.sums" :key="x.label"><span v-if="i"> · </span>{{ x.label }}: {{ cedis(x.pesewas) }}</template></p>
        <p v-if="!s.all" class="text-muted">None.</p>
        <ul v-else class="divide-y divide-default rounded-lg border border-default">
          <li v-for="(r, i) in s.rows" :key="i" class="flex items-start justify-between gap-3 p-2">
            <span class="min-w-0">
              <NuxtLink v-if="r.to" :to="r.to" class="font-medium break-words text-primary underline">{{ r.label }}</NuxtLink>
              <span v-else class="font-medium">{{ r.label }}</span>
              <span v-if="r.note" class="block text-xs break-words text-muted">{{ r.note }}</span>
            </span>
            <span v-if="r.pesewas != null" class="shrink-0 tabular-nums">{{ cedis(r.pesewas) }}</span>
          </li>
        </ul>
        <p v-if="s.all > s.rows.length" class="text-xs text-muted">The first {{ s.rows.length }} of {{ s.all }}. The sums are of all of them.</p>
      </section>
      <p v-if="data.more.length" class="flex flex-wrap gap-2">
        <UButton v-for="m in data.more" :key="m.to" :to="m.to" :label="m.label" color="neutral" variant="outline" size="sm" trailing-icon="i-lucide-arrow-right" />
      </p>
    </template>
  </div>
</template>
