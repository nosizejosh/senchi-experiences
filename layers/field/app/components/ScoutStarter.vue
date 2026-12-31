<script setup lang="ts">
/** One starter place (#1306, D482): the way there, and what the scout found. Whatever they say settles it, and what the open data said of it goes */
import { distanceMetres, farWords } from '../../../booking/shared/utils/liveDay'
import type { Pin } from '../../shared/utils/scouts'
import { COULD_SELL, type GoneWhy, type StarterView } from '../../shared/utils/starter'

const props = defineProps<{ place: StarterView, me: Pin | null }>()
const emit = defineEmits<{ close: [], prospect: [], map: [], gone: [why: GoneWhy] }>()
const sell = computed(() => COULD_SELL.includes(props.place.use))
const way = computed(() => `https://www.google.com/maps/dir/?api=1&destination=${props.place.lat},${props.place.lng}`)
function gone(why: GoneWhy) {
  if (window.confirm(why === 'not_there' ? `${props.place.name} isn't there? It comes off everyone's list.` : `We have ${props.place.name} already? It comes off everyone's list.`)) emit('gone', why)
}
</script>

<template>
  <div class="page">
    <header class="bar">
      <button type="button" class="icon" aria-label="Back to places to check" @click="emit('close')"><ScoutIcon name="back" /></button>
      <h1 tabindex="-1">{{ place.name }}</h1>
    </header>
    <section class="about" aria-label="What the list says">
      <p class="line"><span class="tile"><ScoutIcon :name="useIcon(place.use)" /></span><span class="grow"><b>{{ place.what }}{{ place.town ? `, ${place.town}` : '' }}</b><span class="sub">{{ me ? `${farWords(distanceMetres(me, place))} from you, by the list` : 'Nobody has checked this yet' }}</span></span></p>
      <a class="wide" :href="way" target="_blank" rel="noopener"><ScoutIcon name="pin" />Directions</a>
    </section>
    <section aria-labelledby="found-h">
      <h2 id="found-h">Stand at it. What did you find?</h2>
      <div class="answers">
        <button v-if="sell" type="button" class="big" @click="emit('prospect')">It's here, and could sell with us</button>
        <button type="button" :class="sell ? 'wide' : 'big'" @click="emit('map')">{{ sell ? 'It\'s here: only put it on our map' : 'It\'s here: put it on our map' }}</button>
        <div class="two"><button type="button" class="small" @click="gone('not_there')">It isn't there</button><button type="button" class="small" @click="gone('have_it')">We have it already</button></div>
      </div>
      <p class="sub mt">{{ sell ? 'If it could sell with us, it becomes one of your prospects. ' : '' }}The name and the pin we keep are the ones you give, not the list's.</p>
    </section>
  </div>
</template>

<style scoped>
.about { display: grid; gap: 0.75rem; padding-top: 1rem; }
.line { display: flex; align-items: center; gap: 0.875rem; }
.answers { display: grid; gap: 0.625rem; }
.answers .big { max-width: none; }
</style>
