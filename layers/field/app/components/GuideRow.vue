<script setup lang="ts">
/** One place as a line in a list, the whole line its link (#1128) */
import { guidePath, type GuideCard } from '../../shared/utils/guide'

defineProps<{ place: GuideCard }>()
</script>

<template>
  <NuxtLink :to="guidePath(place.slug)" class="row">
    <span class="min-w-0"><span class="block font-bold leading-snug">{{ place.title }}</span><span class="text-sm text-ds-ink-muted">{{ place.kindName }}{{ place.town ? `, near ${place.town}` : '' }}</span></span>
    <GuideStatus :bookable="place.bookable" />
  </NuxtLink>
</template>

<style scoped>
.row { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; min-height: 4.5rem; padding: 0.5rem 0; border-top: 1px solid var(--ds-line); }
.row:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
