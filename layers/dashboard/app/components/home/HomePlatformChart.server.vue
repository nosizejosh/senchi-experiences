<script setup lang="ts">
// The chart draws in the browser; the server shows its frame (same props as HomePlatformChart.client.vue)
import type { PlatformHomeFigures } from '#layers/shell/types'

defineProps<{ figures: PlatformHomeFigures }>()
</script>

<template>
  <UCard class="shrink-0" :ui="{ body: '!px-0 !pt-0 !pb-3' }">
    <template #header>
      <div>
        <p class="text-xs text-muted uppercase mb-1.5">
          Money collected and our margin
        </p>
        <p class="text-3xl text-highlighted font-semibold">
          ---
        </p>
      </div>
    </template>

    <div class="h-96" />
  </UCard>
</template>
