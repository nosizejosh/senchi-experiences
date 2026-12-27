<script setup lang="ts">
/**
 * One Home card's figure and its change against the days before (#940): the
 * badge goes under the figure when there is no room beside it, and a long
 * amount is set smaller, so neither runs over the next card. The narrowest
 * card leaves 141 px, on a phone.
 */
const props = defineProps<{ value: string, /** Per cent; null when there is nothing to compare with */ change: number | null, danger?: boolean }>()
/** "GH₵98,765" fits at the full size; anything longer doesn't */
const long = computed(() => props.value.length > 9)
</script>

<template>
  <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
    <span class="font-semibold tabular-nums" :class="[long ? 'text-lg leading-8' : 'text-2xl', danger ? 'text-error' : 'text-highlighted']">{{ value }}</span>
    <UBadge
      v-if="change !== null"
      :color="change >= 0 ? 'success' : 'error'"
      variant="subtle"
      class="text-xs"
      :aria-label="`${change >= 0 ? 'Up' : 'Down'} ${Math.abs(change)}% on the days before`"
    >
      {{ change > 0 ? '+' : '' }}{{ change }}%
    </UBadge>
  </div>
</template>
