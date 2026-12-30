<script setup lang="ts">
/** One rule in the control room (#1088, D446): what each of its numbers says, what to do about it, its trend, and the bookings behind each figure */
import type { ControlRoom } from '../../server/utils/controlRoom'

const props = defineProps<{ rule: ControlRoom['rules'][number], today: string, back: number }>()
const emit = defineEmits<{ close: [] }>()
const route = useRoute()
const system = computed(() => `/admin/${route.params.tenant_slug}/system`)
const dayWords = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
/** Lines past the first few are for a rule with one for every partner or product */
const FIRST = 8
const all = ref(false)
const lines = computed(() => all.value ? props.rule.lines : props.rule.lines.slice(0, FIRST))
const open = ref<string | null>(null)
</script>

<template>
  <USlideover :open="true" :title="`${rule.id} ${rule.name}`" :description="rule.measures" :ui="{ content: 'max-w-xl' }" @update:open="(v: boolean) => { if (!v) emit('close') }">
    <template #body>
      <div class="space-y-6 text-sm" :data-control-open="rule.id">
        <section class="space-y-2" aria-label="Its numbers">
          <ul class="divide-y divide-default rounded-lg border border-default">
            <li v-for="l in lines" :key="l.part + l.label" class="space-y-2 p-3" :data-line="l.part">
              <div class="flex items-start justify-between gap-3">
                <div class="min-w-0">
                  <p class="break-words text-muted">{{ l.label }}</p>
                  <p class="text-lg font-semibold text-highlighted">{{ l.value }}</p>
                  <p v-if="l.limit" class="text-xs text-muted">{{ l.limit }}</p>
                  <p v-if="l.why && l.why !== l.value" class="text-xs text-muted">{{ l.why }}</p>
                </div>
                <ControlRoomState :state="l.state" />
              </div>
              <template v-if="rule.day && (l.at != null || l.state === 'red')">
                <UButton :label="open === l.part + l.label ? 'Hide what is behind it' : 'What is behind it'" color="neutral" variant="link" size="sm" class="px-0" :aria-expanded="open === l.part + l.label" @click="open = open === l.part + l.label ? null : l.part + l.label" />
                <ControlRoomBehind v-if="open === l.part + l.label" :measure="rule.measure" :part="l.part" :day="l.day ?? rule.day" />
              </template>
            </li>
          </ul>
          <UButton v-if="rule.lines.length > FIRST" :label="all ? 'Show fewer' : `Show all ${rule.lines.length}`" color="neutral" variant="ghost" size="sm" @click="all = !all" />
          <p v-if="rule.day" class="text-xs text-muted">Worked out {{ rule.workedAt!.slice(0, 16).replace('T', ' ') }}, for {{ dayWords(rule.day) }}.</p>
        </section>

        <section class="space-y-2" aria-label="What to do">
          <h3 class="font-medium text-highlighted">{{ rule.block ? 'What it stops' : 'What to do when it is crossed' }}</h3>
          <p data-control-response>{{ rule.response }}</p>
          <p v-if="rule.partly" class="text-muted">A part of this rule isn't measured yet: its line says which.</p>
          <p v-if="rule.except && rule.except !== ''" class="text-muted">{{ rule.except }}</p>
          <p v-if="rule.tasks.length" class="flex flex-wrap gap-2">
            <UButton v-for="t in rule.tasks" :key="t.label" :to="`${system}/${t.to}`" :label="t.label" size="sm" trailing-icon="i-lucide-arrow-right" @click="emit('close')" />
          </p>
        </section>

        <section v-if="rule.trend" class="space-y-2" aria-label="Trend">
          <h3 class="font-medium text-highlighted">{{ rule.trend.label ?? 'Its number' }}, over {{ back }} days</h3>
          <ControlRoomTrend large :rule="rule.id" :days="rule.trend.days" :unit="rule.trend.unit" :limit-at="rule.trend.limitAt" :limit="rule.trend.limit" :today="today" :back="back" />
          <p v-if="!rule.trend.days.some(d => d.value != null)" class="text-muted">No number in these days.</p>
        </section>

        <p class="text-muted">{{ rule.checked }} · {{ rule.owner }}</p>
        <UButton :to="`${system}/rules?rule=${rule.id}`" label="Its limits and history" color="neutral" variant="outline" size="sm" trailing-icon="i-lucide-arrow-right" />
      </div>
    </template>
  </USlideover>
</template>
