<script setup lang="ts">
/**
 * Places to check (#1306, D480): starter places in the scout's open areas,
 * from open data, and the ones already on our map. All of it is on the phone,
 * so it opens with no signal; the nearest first once the phone says where it is.
 */
import { farWords } from '../../../booking/shared/utils/liveDay'
import { nearestFirst, PLACE_USES, type OurPlaceView, type PlaceUse, type StarterView } from '../../shared/utils/starter'
import type { WaitingPlace } from '../../shared/utils/phoneQueue'
import type { Pin } from '../../shared/utils/scouts'

const props = defineProps<{ starter: StarterView[], ours: WaitingPlace[], me: Pin | null, today: string }>()
const emit = defineEmits<{ me: [pin: Pin], open: [id: string], place: [id: string], add: [], close: [] }>()
const tab = defineModel<'check' | 'ours'>('tab', { required: true })
const use = defineModel<PlaceUse | ''>('use', { required: true })
const STEP = 40
const most = ref(STEP)
watch([tab, use], () => { most.value = STEP })
const all = computed((): Array<StarterView | OurPlaceView> => tab.value === 'check' ? props.starter : props.ours)
const uses = computed(() => (Object.keys(PLACE_USES) as PlaceUse[]).filter(u => all.value.some(p => p.use === u)))
const list = computed(() => nearestFirst(all.value.filter(p => !use.value || !uses.value.includes(use.value) || p.use === use.value), props.me))
const under = (p: (StarterView | OurPlaceView) & { metres: number | null }) => ['what' in p ? p.what : PLACE_USES[p.use].one, p.metres != null ? farWords(p.metres) : 'town' in p ? p.town : null, 'provedAt' in p ? 'waiting' in p && p.waiting ? 'waiting to send' : `checked ${agoWords(p.provedAt, props.today)}` : null].filter(Boolean).join(' · ')

const finding = ref(false)
const problem = ref('')
function locate() {
  problem.value = ''
  if (!('geolocation' in navigator)) { problem.value = 'This phone can\'t say where it is.'; return }
  finding.value = true
  navigator.geolocation.getCurrentPosition((p) => {
    finding.value = false
    emit('me', { lat: p.coords.latitude, lng: p.coords.longitude })
  }, (e) => {
    finding.value = false
    problem.value = e.code === e.PERMISSION_DENIED ? 'Your phone isn\'t sharing where you are. Allow location for this site.' : 'I couldn\'t find you. Step into the open and try again.'
  }, { enableHighAccuracy: true, timeout: 30_000, maximumAge: 60_000 })
}
</script>

<template>
  <div class="page">
    <header class="bar">
      <button type="button" class="icon" aria-label="Back" @click="emit('close')"><ScoutIcon name="back" /></button>
      <h1 tabindex="-1">Places to check</h1>
    </header>

    <div class="tabs" role="group" aria-label="Which places">
      <button type="button" :aria-pressed="tab === 'check'" @click="tab = 'check'">To check <span>{{ starter.length }}</span></button>
      <button type="button" :aria-pressed="tab === 'ours'" @click="tab = 'ours'">On our map <span>{{ ours.length }}</span></button>
    </div>
    <p class="sub">{{ tab === 'check' ? 'From open data, so some are wrong or gone. Go there, then say what you found.' : 'Proved by a scout who stood there. Tap one to check it again.' }}</p>

    <div class="tools">
      <button type="button" class="wide" :disabled="finding" @click="locate"><ScoutIcon name="locate" />{{ finding ? 'Finding you…' : me ? 'Nearest first. Again' : 'Nearest to me first' }}</button>
      <label v-if="uses.length > 1" class="field"><span class="sr-only">Show</span><select v-model="use"><option value="">Everything</option><option v-for="u in uses" :key="u" :value="u">{{ PLACE_USES[u].label }}</option></select></label>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    </div>

    <p v-if="!list.length" class="card">{{ tab === 'check' ? 'Nothing left to check here. Well done.' : 'Nothing yet. Prove one, and it shows here.' }}</p>
    <ul v-else class="list">
      <li v-for="p in list.slice(0, most)" :key="p.id">
        <button type="button" class="row" :disabled="'unsent' in p && !!p.unsent" @click="tab === 'check' ? emit('open', p.id) : emit('place', p.id)">
          <span class="tile"><ScoutIcon :name="useIcon(p.use)" /></span>
          <span class="grow"><b>{{ p.name }}</b><span class="sub">{{ under(p) }}</span></span>
          <ScoutIcon name="next" class="go" />
        </button>
      </li>
    </ul>
    <button v-if="list.length > most" type="button" class="wide" @click="most += STEP">Show more ({{ list.length - most }})</button>

    <div class="dock"><button type="button" class="big" @click="emit('add')"><ScoutIcon name="plus" />Add a place that's missing</button></div>
  </div>
</template>

<style scoped>
.page { gap: 1rem; }
.tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 0.25rem; margin-top: 1rem; padding: 0.25rem; border-radius: 0.875rem; background: var(--ds-surface-muted); }
.tabs button { min-height: 2.75rem; border-radius: 0.625rem; font-size: 0.9375rem; font-weight: 700; }
.tabs button[aria-pressed='true'] { background: var(--ds-surface-raised); box-shadow: 0 0 0 1px var(--ds-line); }
.tabs span { margin-left: 0.25rem; font-weight: 600; color: var(--ds-ink-muted); }
.tools { display: grid; gap: 0.625rem; }
.tools .field { margin-top: 0; }
</style>
