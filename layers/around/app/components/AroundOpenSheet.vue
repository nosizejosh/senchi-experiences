<script setup lang="ts">
/**
 * Open a table (#935): seats beside you at something you have booked. Which
 * stop, what it's for and how many seats; everything else comes from the
 * booking. With nothing that can be a table, it says what would.
 */
import { UPS } from '../../shared/utils/around'
import type { AroundAct, AroundView } from '../../server/utils/aroundData'

const props = defineProps<{ view: AroundView, busy: boolean }>()
const emit = defineEmits<{ close: [], act: [AroundAct] }>()
const stop = ref(props.view.stops[0]?.id ?? '')
const up = ref<string>(props.view.stops[0]?.up ?? 'lake-day')
watch(stop, (id) => { up.value = props.view.stops.find(s => s.id === id)?.up ?? up.value })
const seats = ref(Math.min(2, props.view.rules.seats))
</script>

<template>
  <LazySlideSheet labelledby="ar-open" @close="emit('close')">
    <template #top><h2 id="ar-open" class="font-heading text-xl font-extrabold">Open a table</h2></template>
    <div class="px-5 pb-6 pt-1">
      <template v-if="view.stops.length">
        <p>Others can ask for a seat beside you. You say yes to each one, and they book and pay for their own place.</p>
        <form @submit.prevent="emit('act', { do: 'open', stop, up, seats })">
          <fieldset class="mt-4">
            <legend class="text-lg font-extrabold">Which one?</legend>
            <label v-for="s in view.stops" :key="s.id" class="pick"><input v-model="stop" type="radio" name="ar-stop" :value="s.id"><span><b class="block">{{ s.what }}</b><span class="text-sm">{{ aroundDay(s.date) }}, {{ s.time }}, with {{ s.partner }}</span></span></label>
          </fieldset>
          <label for="ar-up" class="mt-4 block text-lg font-extrabold">Show it under</label>
          <select id="ar-up" v-model="up" class="field mt-1.5 w-full"><option v-for="u in UPS" :key="u.key" :value="u.key">{{ u.label }}</option></select>
          <fieldset class="mt-4">
            <legend class="text-lg font-extrabold">How many more people?</legend>
            <div class="mt-1.5 flex flex-wrap gap-2"><label v-for="n in view.rules.seats" :key="n" class="chip" :class="{ 'is-on': seats === n }"><input v-model="seats" type="radio" name="ar-seats" :value="n" class="sr-only">{{ n }}</label></div>
          </fieldset>
          <p class="mt-4 text-sm">They see your first name, the kind of thing it is, the day, morning or evening, and about what it costs. What it is exactly, when, with whom and where to meet go only to those you say yes to.</p>
          <button type="submit" class="main mt-4" :disabled="busy || !stop">Open it</button>
        </form>
      </template>
      <template v-else>
        <p>A table is something you've booked with a partner at a set time, that others can book a place on too: a walk, a cruise, a dinner out. You haven't one coming up.</p>
        <p class="mt-3 text-sm">Nothing run by the place you're staying can be one, so nobody learns where that is.</p>
        <button type="button" class="main mt-4" @click="emit('close')">Back</button>
      </template>
    </div>
  </LazySlideSheet>
</template>

<style scoped>
.pick { display: flex; align-items: center; gap: 0.75rem; min-height: 60px; border-bottom: 1px solid var(--ds-line); cursor: pointer; }
.pick input { flex: none; width: 1.5rem; height: 1.5rem; accent-color: var(--ds-lagoon-deep); }
.field { display: block; min-height: 52px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-m); background: #fff; font-size: 1rem; color: var(--ds-ink); }
.chip { display: grid; place-items: center; min-width: 52px; min-height: 48px; border: 1px solid var(--ds-line-strong); border-radius: 999px; font-weight: 800; cursor: pointer; }
.chip.is-on { border-color: var(--ds-lagoon-deep); background: var(--ds-lagoon-deep); color: #fff; }
.chip:has(input:focus-visible) { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
.main { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 52px; border-radius: 999px; background: var(--ds-primary); color: var(--ds-on-primary); font-weight: 800; }
.main:disabled { background: var(--ds-surface-muted); color: var(--ds-ink-muted); }
button:focus-visible, input:focus-visible, select:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
