<script setup lang="ts">
/**
 * Places on a public map that nobody of ours has checked (#1306, D482):
 * leads, to go and see. Kept on the phone with the rest, so it opens with no
 * signal. Where the phone is stays on it: only the order of the list changes.
 */
import { distanceMetres } from '../../../booking/shared/utils/liveDay'
import { awayWords, BASE_CREDIT, type StarterPlace } from '../../shared/utils/basePlaces'
import type { Pin } from '../../shared/utils/scouts'

const props = defineProps<{ starters: StarterPlace[], /** There are others, farther from the middle */ more: boolean }>()
const emit = defineEmits<{ open: [starter: StarterPlace], close: [] }>()
const here = useState<Pin | null>('scout-starters-here', () => null)
const finding = ref(false)
const problem = ref('')
function locate() {
  problem.value = ''
  if (!('geolocation' in navigator)) { problem.value = 'This phone can\'t say where it is.'; return }
  finding.value = true
  navigator.geolocation.getCurrentPosition((p) => {
    here.value = { lat: p.coords.latitude, lng: p.coords.longitude }
    finding.value = false
  }, (e) => {
    finding.value = false
    problem.value = e.code === e.PERMISSION_DENIED ? 'Your phone isn\'t sharing where you are. Allow location for this site.' : 'I couldn\'t find you. Step into the open and try again.'
  }, { enableHighAccuracy: true, timeout: 30_000, maximumAge: 60_000 })
}
const list = computed(() => {
  const at = here.value
  if (!at) return props.starters.map(p => ({ p, away: '' }))
  return props.starters.map(p => ({ p, d: distanceMetres(at, p) })).sort((a, b) => a.d - b.d).map(({ p, d }) => ({ p, away: awayWords(d) }))
})
</script>

<template>
  <div class="page">
    <header class="bar">
      <button type="button" class="icon" aria-label="Back" @click="emit('close')"><ScoutIcon name="back" /></button>
      <h1 tabindex="-1">Nobody has checked these</h1>
    </header>
    <p>They are on a public map, and that is all we know. Some have moved, closed or were never there. Go and see one, then add it from what you find.</p>
    <div>
      <button type="button" class="wide" :disabled="finding" @click="locate"><ScoutIcon name="locate" />{{ finding ? 'Finding you…' : here ? 'Nearest to me again' : 'Nearest to me first' }}</button>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    </div>
    <p v-if="!list.length" class="sub">None left in your open areas.</p>
    <ul v-else class="list" aria-label="Places nobody has checked">
      <li v-for="{ p, away } in list" :key="p.id">
        <button type="button" class="row" @click="emit('open', p)">
          <span class="grow"><b>{{ p.name }}</b><span class="sub">{{ starterWords(p) }}<template v-if="away"> · {{ away }}</template></span></span>
          <ScoutIcon name="next" class="go" />
        </button>
      </li>
    </ul>
    <p v-if="more" class="sub">These are the {{ starters.length }} nearest the middle of your areas. There are more farther out.</p>
    <p class="sub">From {{ BASE_CREDIT.words }} <template v-for="(l, i) in BASE_CREDIT.links" :key="l.url"><template v-if="i"> · </template><a :href="l.url" target="_blank" rel="noopener">{{ l.label }}</a></template></p>
  </div>
</template>

<style scoped>
.page a { display: inline-flex; align-items: center; min-height: 2.75rem; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }
</style>
