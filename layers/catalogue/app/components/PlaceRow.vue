<script setup lang="ts">
/** One place found for what was typed (#1270, D470): what kind it is, its name with the letters typed marked, and where it is */
import type { PlaceKind } from '../../shared/utils/places'
import { matched } from '../lib/placeSaid'

const props = defineProps<{ name: string, line: string | null, kind: PlaceKind, typed: string }>()
const parts = computed(() => matched(props.name, props.typed))
const WORDS: Record<PlaceKind, string> = { town: 'Town', landmark: 'Landmark', hotel: 'Hotel', address: 'Address', airport: 'Airport' }
</script>

<template>
  <button type="button" class="p-row">
    <span class="p-icon" aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path v-if="kind === 'hotel'" d="M3 18V8M3 14h18v4M21 14v-2a3 3 0 0 0-3-3h-7v5" />
        <path v-else-if="kind === 'town'" d="M4 20V11l5-4 5 4v9M14 20v-7h6v7M3 20h18M8 20v-4h2v4" />
        <path v-else d="M4 20h16M6 20v-9M10 20v-9M14 20v-9M18 20v-9M4 11l8-6 8 6z" />
      </svg>
    </span>
    <span class="min-w-0">
      <b class="block">{{ parts[0] }}<mark v-if="parts[1]">{{ parts[1] }}</mark>{{ parts[2] }}</b>
      <span class="block text-sm text-ds-ink-muted">{{ WORDS[kind] }}{{ line ? `, ${line}` : '' }}{{ kind === 'town' && line ? ' Region' : '' }}</span>
    </span>
  </button>
</template>

<style scoped>
.p-row { display: flex; width: 100%; align-items: center; gap: 0.75rem; min-height: 56px; padding: 0.375rem 0; border-bottom: 1px solid var(--ds-line); text-align: left; font-size: 0.9375rem; color: var(--ds-ink); }
.p-icon { display: grid; flex: none; place-items: center; width: 40px; height: 40px; border-radius: var(--ds-radius-m); background: var(--ds-surface-muted); color: var(--ds-lagoon-deep); }
mark { border-radius: 3px; background: var(--ds-surface-tint); color: inherit; }
.p-row:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
