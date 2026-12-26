<script setup lang="ts">
/**
 * What are you up for? (canvas "People around, chosen"): one bubble for each
 * thing. A number shows only when the
 * server sends one, from three people up. Radio buttons, so a keyboard moves
 * through them as easily as a thumb.
 */
import type { AroundView } from '../../server/utils/aroundData'

const props = defineProps<{ ups: AroundView['ups'] }>()
const picked = defineModel<string>({ required: true })
/** Where each sits, in per cent of the box: centre across, centre down, width */
const SPOTS = [[45, 67, 35], [22, 25, 38], [71, 29, 40], [84, 76, 29], [13, 78, 25]]
const tables = (n: number) => n === 1 ? '1 table' : `${n} tables`
const all = computed(() => props.ups.map((u, i) => ({ ...u, style: { left: `${SPOTS[i]![0]}%`, top: `${SPOTS[i]![1]}%`, width: `${SPOTS[i]![2]}%` } })))
</script>

<template>
  <fieldset class="bubbles">
    <legend class="sr-only">What are you up for?</legend>
    <label v-for="u in all" :key="u.key" class="bubble" :class="{ 'is-on': picked === u.key }" :style="u.style">
      <input v-model="picked" type="radio" name="around-up" :value="u.key" class="sr-only">
      <span class="font-extrabold leading-tight">{{ u.label }}</span>
      <span v-if="u.count" class="text-[0.8125rem] leading-tight">{{ u.count }} up for it</span>
      <span v-if="u.tables.length" class="text-[0.8125rem] font-bold leading-tight">{{ tables(u.tables.length) }}</span>
    </label>
  </fieldset>
</template>

<style scoped>
.bubbles { position: relative; aspect-ratio: 374 / 300; max-width: 26rem; margin-inline: auto; }
.bubble { position: absolute; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; aspect-ratio: 1; transform: translate(-50%, -50%); padding: 0.5rem; border-radius: 50%; background: var(--ds-calm); color: var(--ds-ink); text-align: center; cursor: pointer; }
.bubble.is-on { background: var(--ds-lagoon-deep); color: #fff; }
.bubble:has(input:focus-visible) { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
