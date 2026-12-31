<script setup lang="ts">
/** Before, across from or after the landmark, and which side (#1307, design D): two taps, for somebody coming from the town they can change. One form for a partner, a scout and the back office */
import { GATE_PLACES, GATE_SIDES, type GatePlace, type GateSide } from '../../shared/utils/gate'

export interface WhereSaid { place: GatePlace | null, side: GateSide | null, from: string | null, to: string | null }
defineProps<{ /** "your gate is", "their gate is" */ whose: string, towns: string[], problem?: string }>()
const said = defineModel<WhereSaid>({ required: true })
const set = (v: Partial<WhereSaid>) => { said.value = { ...said.value, ...v } }
const changing = ref(false)
const lane = computed(() => said.value.place === 'lane')
const PLACES = (['before', 'across', 'after'] as const).map(k => [k, GATE_PLACES[k]] as const)
const id = useId()
</script>

<template>
  <fieldset class="gw" :aria-describedby="problem ? `${id}-p` : undefined">
    <legend>{{ lane ? `There's only one way in, down the lane` : `Coming from ${said.from ?? '…'}, ${whose}` }}</legend>
    <template v-if="!lane">
      <div class="seg is-three" role="group" aria-label="Before or after the landmark">
        <button v-for="[k, words] in PLACES" :key="k" type="button" :aria-pressed="said.place === k" @click="set({ place: k })">{{ words }}</button>
      </div>
      <div class="seg" role="group" aria-label="Which side">
        <button v-for="(words, k) in GATE_SIDES" :key="k" type="button" :aria-pressed="said.side === k" @click="set({ side: k })">{{ words }}</button>
      </div>
      <div v-if="changing" class="towns">
        <label :for="`${id}-a`">People come from<select :id="`${id}-a`" :value="said.from ?? ''" @change="set({ from: ($event.target as HTMLSelectElement).value || null })"><option value="" disabled>Choose a town</option><option v-for="t in towns" :key="t" :value="t">{{ t }}</option></select></label>
        <label :for="`${id}-b`">Or the other way, from<select :id="`${id}-b`" :value="said.to ?? ''" @change="set({ to: ($event.target as HTMLSelectElement).value || null })"><option value="">Nobody comes that way</option><option v-for="t in towns" :key="t" :value="t">{{ t }}</option></select></label>
      </div>
    </template>
    <p v-if="problem" :id="`${id}-p`" class="bad" role="alert">{{ problem }}</p>
    <div class="links">
      <button v-if="!lane" type="button" :aria-expanded="changing" @click="changing = !changing">{{ changing ? 'Done with the towns' : 'Change the towns' }}</button>
      <button type="button" @click="set(lane ? { place: null } : { place: 'lane', side: null })">{{ lane ? 'It\'s on a road after all' : 'There\'s only one way in' }}</button>
    </div>
  </fieldset>
</template>

<style scoped>
.gw { min-width: 0; margin: 0; padding: 0; border: 0; }
legend { padding: 0; font-size: 0.9375rem; font-weight: 700; line-height: 1.4; }
.seg { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.25rem; margin-top: 0.5rem; padding: 0.1875rem; border-radius: 0.75rem; background: var(--ds-surface-muted); }
.is-three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.seg button { min-height: 2.75rem; padding: 0 0.25rem; border-radius: 0.5625rem; font-size: 0.875rem; font-weight: 700; }
.seg button[aria-pressed="true"] { background: var(--ds-primary); color: var(--ds-on-primary); }
.towns { display: grid; grid-template-columns: 1fr 1fr; gap: 0.625rem; margin-top: 0.75rem; }
.towns label { display: grid; gap: 0.375rem; font-size: 0.875rem; font-weight: 600; }
select { width: 100%; min-height: 3rem; padding: 0 0.625rem; border: 1px solid var(--ds-line-strong); border-radius: 0.75rem; background: var(--ds-surface-raised); font-size: 1rem; }
.links { display: flex; flex-wrap: wrap; gap: 0 1rem; }
.links button { min-height: 2.75rem; font-size: 0.875rem; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }
.bad { margin-top: 0.5rem; font-size: 0.875rem; font-weight: 600; color: var(--ds-danger); }
button:focus-visible, select:focus-visible { outline: 3px solid var(--ds-focus); outline-offset: 2px; }
</style>
