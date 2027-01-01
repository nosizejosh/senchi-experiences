<script setup lang="ts">
/** How near a public hunt is to its least number: a spot for each player it needs, filled as tickets go */
const props = defineProps<{ sold: number, least: number, small?: boolean }>()
/** Past this many they say nothing a number doesn't */
const MOST = 16
const filled = computed(() => Math.min(props.sold, props.least))
</script>

<template>
  <div v-if="least <= MOST" class="dots" :class="{ 'is-small': small }" role="img" :aria-label="`${filled} of the ${least} players it needs have a ticket`">
    <i v-for="n in least" :key="n" :class="{ in: n <= filled }"><svg v-if="n <= filled" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></i>
  </div>
</template>

<style scoped>
.dots { display: flex; flex-wrap: wrap; gap: 7px; }
.dots i { display: grid; flex: none; place-items: center; width: 30px; height: 30px; border: 2px dashed var(--ds-line-strong); border-radius: 50%; }
.dots i.in { border: 0; background: var(--ds-lagoon-deep); color: #fff; }
.is-small i { width: 24px; height: 24px; }
</style>
