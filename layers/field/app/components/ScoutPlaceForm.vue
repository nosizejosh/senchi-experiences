<script setup lang="ts">
/** A place for our own map (#1306, D482, D483): its name as people there say it, what it is, and a pin from the phone, standing there. From a starter place, one of ours checked again, or one no list has */
import { areaFor, type Pin } from '../../shared/utils/scouts'
import { checkPlace, NAME_MOST, PLACE_USES, type OurPlaceView, type PlaceUse, type StarterView } from '../../shared/utils/starter'
import type { ScoutHome } from '../utils/scoutStore'

const props = defineProps<{ home: ScoutHome, start?: StarterView | null, again?: OurPlaceView | null }>()
const emit = defineEmits<{ save: [f: Pin & { name: string, use: PlaceUse }], close: [] }>()
const was = props.start ?? props.again ?? null
// Theirs is shown and never filled in: what we keep is what the scout reads there (D482)
const name = ref(props.again?.name ?? '')
const use = ref<PlaceUse | ''>(was?.use ?? '')
const pin = ref<Pin | null>(null)
const area = computed(() => pin.value ? areaFor(pin.value, props.home.areas, props.home.edgeMetres) : null)
const problem = ref('')
function save() {
  const c = checkPlace({ name: name.value, use: use.value, lat: pin.value?.lat ?? Number.NaN, lng: pin.value?.lng ?? Number.NaN })
  problem.value = 'problem' in c ? c.problem : !area.value ? 'You are outside your open areas.' : ''
  if (!problem.value && 'fields' in c) emit('save', c.fields)
}
</script>

<template>
  <form class="page" novalidate @submit.prevent="save" @input="problem = ''">
    <header class="bar">
      <button type="button" class="icon" aria-label="Back" @click="emit('close')"><ScoutIcon name="back" /></button>
      <h1 tabindex="-1">{{ again ? 'Check it again' : 'Put it on our map' }}</h1>
    </header>
    <label class="field is-top pad"><span>Its name, as people there say it</span><input v-model="name" type="text" autocomplete="off" autocapitalize="words" :maxlength="NAME_MOST"><span v-if="start" class="sub">The list calls it {{ start.name }}. Write what the sign or the people there say.</span></label>
    <fieldset>
      <legend>What is it?</legend>
      <div class="choices">
        <label v-for="(u, k) in PLACE_USES" :key="k" class="choice" :class="{ on: use === k }"><input v-model="use" type="radio" name="use" :value="k" class="sr-only"><ScoutIcon :name="useIcon(k)" /><span class="grow">{{ u.one }}</span></label>
      </div>
    </fieldset>
    <section aria-labelledby="stand-h">
      <h2 id="stand-h">Stand at its gate or its middle</h2>
      <ScoutPin v-model="pin" here :words="area?.name ?? 'Outside your open areas'" :off="!area" />
      <ScoutFar v-if="was" :pin="pin" :start="was" :most="home.farMetres" />
    </section>
    <div class="dock">
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <button type="submit" class="big">Save</button>
    </div>
  </form>
</template>

<style scoped>
.pad { padding-top: 1rem; margin-top: 0; }
.choice svg { flex: none; font-size: 1.375rem; }
</style>
