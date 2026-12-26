<script setup lang="ts">
/**
 * Money collected and 82Brands' margin per day or week across all hosts
 * (#524, D188): payments Paystack confirmed and companies' bank transfers, and what hosts are charged in the
 * margin (#802, #807, D370), worked out on the server
 * (GET /api/admin/platform/home).
 */
import { format } from 'date-fns'
import { VisXYContainer, VisLine, VisAxis, VisArea, VisCrosshair, VisTooltip } from '@unovis/vue'
import type { PlatformHomeFigures } from '#layers/shell/types'

const cardRef = useTemplateRef<HTMLElement | null>('cardRef')
const props = defineProps<{ figures: PlatformHomeFigures }>()

type DataRecord = { date: Date, collected: number, margin: number }

const { width } = useElementSize(cardRef)

// Cedis, from the server's pesewas
const data = computed<DataRecord[]>(() => props.figures.series.map(s => ({ date: new Date(`${s.date}T00:00:00Z`), collected: s.collectedPesewas / 100, margin: s.marginPesewas / 100 })))

const x = (_: DataRecord, i: number) => i
const yCollected = (d: DataRecord) => d.collected
const yMargin = (d: DataRecord) => d.margin

const totalCollected = computed(() => data.value.reduce((n, d) => n + d.collected, 0))
const totalMargin = computed(() => data.value.reduce((n, d) => n + d.margin, 0))

const formatNumber = (n: number) => `GH₵${n.toLocaleString('en-GH', { maximumFractionDigits: 0 })}`

const formatDate = (date: Date): string => ({
  daily: format(date, 'd MMM'),
  weekly: `week of ${format(date, 'd MMM')}`,
  monthly: format(date, 'MMM yyy')
})[props.figures.period]

const xTicks = (i: number) => {
  if (i === 0 || i === data.value.length - 1 || !data.value[i]) return ''
  return formatDate(data.value[i].date)
}

const template = (d: DataRecord) => `${formatDate(d.date)}: collected ${formatNumber(d.collected)}, margin ${formatNumber(d.margin)}`
</script>

<template>
  <UCard ref="cardRef" :ui="{ root: 'overflow-visible', body: '!px-0 !pt-0 !pb-3' }">
    <template #header>
      <div class="flex flex-wrap gap-x-8 gap-y-2">
        <div>
          <p class="text-xs text-muted uppercase mb-1.5 flex items-center gap-1.5">
            <span class="inline-block size-2 rounded-full bg-primary" aria-hidden="true" /> Money collected
          </p>
          <p class="text-3xl text-highlighted font-semibold">
            {{ formatNumber(totalCollected) }}
          </p>
        </div>
        <div>
          <p class="text-xs text-muted uppercase mb-1.5 flex items-center gap-1.5">
            <span class="inline-block size-2 rounded-full bg-success" aria-hidden="true" /> Our margin
          </p>
          <p class="text-3xl text-highlighted font-semibold">
            {{ formatNumber(totalMargin) }}
          </p>
        </div>
      </div>
    </template>

    <VisXYContainer :data="data" :padding="{ top: 40 }" class="h-96" :width="width">
      <VisLine :x="x" :y="yCollected" color="var(--ui-primary)" />
      <VisArea :x="x" :y="yCollected" color="var(--ui-primary)" :opacity="0.1" />
      <VisLine :x="x" :y="yMargin" color="var(--ui-success)" />
      <VisAxis type="x" :x="x" :tick-format="xTicks" />
      <VisCrosshair color="var(--ui-primary)" :template="template" />
      <VisTooltip />
    </VisXYContainer>
  </UCard>
</template>

<style scoped>
.unovis-xy-container {
  --vis-crosshair-line-stroke-color: var(--ui-primary);
  --vis-crosshair-circle-stroke-color: var(--ui-bg);

  --vis-axis-grid-color: var(--ui-border);
  --vis-axis-tick-color: var(--ui-border);
  --vis-axis-tick-label-color: var(--ui-text-dimmed);

  --vis-tooltip-background-color: var(--ui-bg);
  --vis-tooltip-border-color: var(--ui-border);
  --vis-tooltip-text-color: var(--ui-text-highlighted);
}
</style>
