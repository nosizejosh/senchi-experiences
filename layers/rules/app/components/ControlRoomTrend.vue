<script setup lang="ts">
/**
 * One number over the days, with its limit as a dashed line (#1088). A day
 * with no number is a gap, never 0. Small on a tile, where the tile says the
 * number; `large` in the rule's sheet, read by pointer or arrow keys, with
 * every day in a table below it.
 */
import { controlTrendWords, daysApart } from '../../shared/utils/controlRoom'

const props = defineProps<{ rule: string, days: Array<{ day: string, value: number | null }>, unit: string | null, limitAt: number | null, limit: string | null, today: string, back: number, large?: boolean }>()
const words = (v: number | null) => controlTrendWords(props.rule, v, props.unit)
const dayWords = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

const known = computed(() => props.days.flatMap(d => d.value == null ? [] : [{ day: d.day, value: d.value }]))
const range = computed(() => {
  const all = [...known.value.map(d => d.value), ...(props.limitAt == null ? [] : [props.limitAt])]
  const [low, high] = [Math.min(...all), Math.max(...all)]
  const room = (high - low || Math.abs(high) || 1) * 0.12
  return { low, high, from: low - room, to: high + room }
})
/** In hundredths of the box, so it fits any width */
const x = (day: string) => 100 - Math.min(100, daysApart(day, props.today) * 100 / Math.max(1, props.back - 1))
const y = (v: number) => 100 - (v - range.value.from) * 100 / (range.value.to - range.value.from)
/** Runs of days next to each other: a day missing, or with no number, ends one */
const lines = computed(() => {
  const out: Array<Array<{ day: string, value: number }>> = []
  for (const d of known.value) {
    const last = out.at(-1)
    if (last && daysApart(last.at(-1)!.day, d.day) === 1) last.push(d)
    else out.push([d])
  }
  return out
})
const path = (run: Array<{ day: string, value: number }>) => run.map((d, i) => `${i ? 'L' : 'M'}${x(d.day).toFixed(2)} ${y(d.value).toFixed(2)}`).join(' ')
const alone = computed(() => lines.value.flatMap(l => l.length === 1 ? l : []))
const end = computed(() => known.value.at(-1))

const at = ref<number | null>(null)
const read = computed(() => at.value == null ? null : known.value[at.value] ?? null)
function point(e: PointerEvent) {
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const px = (e.clientX - box.left) * 100 / box.width
  at.value = known.value.reduce((best, d, i) => Math.abs(x(d.day) - px) < Math.abs(x(known.value[best]!.day) - px) ? i : best, 0)
}
const step = (n: number) => { at.value = Math.min(known.value.length - 1, Math.max(0, (at.value ?? known.value.length - 1) + n)) }
const said = computed(() => {
  const [first, last] = [known.value[0], end.value]
  if (!first || !last) return 'No number in these days'
  return `${dayWords(first.day)}: ${words(first.value)}. ${dayWords(last.day)}: ${words(last.value)}.${props.limit ? ` Limit: ${props.limit}.` : ''}`
})
</script>

<template>
  <div v-if="known.length" :data-trend="rule">
    <div v-if="large" class="mb-1 flex justify-between gap-2 text-xs text-muted">
      <span>{{ words(range.high) }}</span>
      <span v-if="limit && limitAt != null">- - Limit: {{ limit }}</span>
    </div>
    <div
      class="relative" :class="large ? 'h-36 cursor-crosshair rounded focus-visible:outline-2 focus-visible:outline-primary' : 'h-9'" role="img" :aria-label="said" :tabindex="large ? 0 : undefined"
      v-on="large ? { pointermove: point, pointerdown: point, pointerleave: () => { at = null }, blur: () => { at = null }, keydown: (e: KeyboardEvent) => { if (e.key === 'ArrowLeft') { step(-1); e.preventDefault() } else if (e.key === 'ArrowRight') { step(1); e.preventDefault() } } } : {}"
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" class="absolute inset-0 size-full overflow-visible" aria-hidden="true">
        <line v-if="limitAt != null" x1="0" x2="100" :y1="y(limitAt)" :y2="y(limitAt)" class="stroke-current text-muted" stroke-width="1.5" stroke-dasharray="6 4" vector-effect="non-scaling-stroke" />
        <path v-for="(l, i) in lines" :key="i" :d="path(l)" fill="none" class="stroke-current text-toned" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />
        <line v-if="read" :x1="x(read.day)" :x2="x(read.day)" y1="0" y2="100" class="stroke-current text-muted" stroke-width="1" vector-effect="non-scaling-stroke" />
      </svg>
      <span v-for="d in alone.filter(a => a !== end)" :key="d.day" class="absolute size-1.5 -translate-1/2 rounded-full bg-(--ui-text-toned)" :style="{ left: `${x(d.day)}%`, top: `${y(d.value)}%` }" />
      <span v-if="end" class="absolute size-2 -translate-1/2 rounded-full bg-(--ui-text-toned) ring-2 ring-(--ui-bg)" :style="{ left: `${x((read ?? end).day)}%`, top: `${y((read ?? end).value)}%` }" />
      <span v-if="read" class="pointer-events-none absolute top-0 z-10 rounded bg-inverted px-2 py-1 text-xs whitespace-nowrap text-inverted" :class="x(read.day) > 50 ? '-translate-x-full' : ''" :style="{ left: `${x(read.day)}%` }"><b>{{ words(read.value) }}</b> {{ dayWords(read.day) }}</span>
    </div>
    <template v-if="large">
      <p class="sr-only" aria-live="polite">{{ read ? `${dayWords(read.day)}: ${words(read.value)}` : '' }}</p>
      <div class="mt-1 flex justify-between gap-2 text-xs text-muted">
        <span>{{ words(range.low) }}</span><span>{{ back }} days to {{ dayWords(today) }}</span>
      </div>
      <details class="mt-2 text-sm">
        <summary class="cursor-pointer text-muted">Every day in a table</summary>
        <div class="mt-2 max-h-64 overflow-y-auto rounded-lg border border-default" tabindex="0" role="region" aria-label="Every day">
          <table class="w-full text-left text-sm">
            <thead><tr class="border-b border-default"><th scope="col" class="p-2 font-medium">Day</th><th scope="col" class="p-2 text-right font-medium">Number</th></tr></thead>
            <tbody><tr v-for="d in days.toReversed()" :key="d.day" class="border-b border-default last:border-0"><td class="p-2">{{ dayWords(d.day) }}</td><td class="p-2 text-right tabular-nums">{{ words(d.value) }}</td></tr></tbody>
          </table>
        </div>
      </details>
    </template>
  </div>
</template>
