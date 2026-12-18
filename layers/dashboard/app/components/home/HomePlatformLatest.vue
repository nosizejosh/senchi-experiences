<script setup lang="ts">
/**
 * The latest bookings across every host in the chosen dates (#524, D188):
 * code, host, day, status and total. No guest name, phone or email here.
 */
import { h, resolveComponent } from 'vue'
import type { TableColumn } from '@nuxt/ui'
import type { PlatformHomeFigures } from '#layers/shell/types'

const props = defineProps<{ figures: PlatformHomeFigures }>()
type Row = PlatformHomeFigures['latest'][number]

const UBadge = resolveComponent('UBadge')
const NuxtLink = resolveComponent('NuxtLink')
const cedis = (p: number | null) => p == null ? '—' : `GH₵${(p / 100).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const columns: TableColumn<Row>[] = [
  {
    accessorKey: 'code',
    header: 'Booking',
    cell: ({ row }) => h(NuxtLink, { to: `/admin/${row.original.hostSlug}/bookings/${row.original.code}`, class: 'font-medium text-highlighted hover:underline' }, () => row.original.code)
  },
  {
    accessorKey: 'hostName',
    header: 'Host',
    cell: ({ row }) => h(NuxtLink, { to: `/admin/${row.original.hostSlug}`, class: 'hover:underline' }, () => row.original.hostName)
  },
  { accessorKey: 'date', header: 'Day', meta: { class: { th: 'hidden sm:table-cell', td: 'hidden sm:table-cell whitespace-nowrap' } } },
  {
    accessorKey: 'status',
    header: 'Status',
    cell: ({ row }) => {
      const s = STATUS_LABEL[row.original.status] ?? { label: row.original.status, color: 'neutral' as const }
      return h(UBadge, { variant: 'subtle', color: s.color }, () => s.label)
    }
  },
  {
    accessorKey: 'totalPesewas',
    header: () => h('div', { class: 'text-right' }, 'Amount'),
    cell: ({ row }) => h('div', { class: 'text-right font-medium tabular-nums whitespace-nowrap' }, cedis(row.original.totalPesewas))
  }
]
</script>

<template>
  <div>
    <h2 class="mb-2 text-sm font-semibold text-highlighted">
      Latest bookings, all hosts
    </h2>
    <UTable
      :data="props.figures.latest"
      :columns="columns"
      empty="No bookings made in these dates."
      class="shrink-0"
      :ui="{
        base: 'table-fixed border-separate border-spacing-0',
        thead: '[&>tr]:bg-elevated/50 [&>tr]:after:content-none',
        tbody: '[&>tr]:last:[&>td]:border-b-0',
        th: 'first:rounded-l-lg last:rounded-r-lg border-y border-default first:border-l last:border-r',
        td: 'border-b border-default'
      }"
    />
  </div>
</template>
