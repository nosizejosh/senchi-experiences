<script setup lang="ts">
/** Setting a pin (#1103, D443): where the phone is, or one pasted from Google Maps. The phone's own position needs no signal */
import { parsePin, type Pin } from '../../shared/utils/scouts'

const props = defineProps<{ /** What they tap to pin it, when there are two on a screen */ stand?: string, /** What the place is called, once there is a pin */ words: string, off?: boolean, /** Only where the phone is: a place is proved by standing there (#1306) */ here?: boolean }>()
const pin = defineModel<Pin | null>({ required: true })
/** How sure the phone was, each time the pin is set; null for one that was pasted (#1307) */
const emit = defineEmits<{ within: [metres: number | null] }>()
/** How sure the phone is, in metres; null for a pin that was pasted or kept */
const within = ref<number | null>(null)
const finding = ref(false)
const problem = ref('')
const pasting = ref(false)
const pasted = ref('')
const orPaste = props.here ? '.' : ', or paste the pin.'
function locate() {
  problem.value = ''
  if (!('geolocation' in navigator)) { problem.value = props.here ? 'This phone can\'t say where it is, so it can\'t prove a place.' : 'This phone can\'t say where it is. Paste the pin instead.'; pasting.value = !props.here; return }
  finding.value = true
  navigator.geolocation.getCurrentPosition((p) => {
    pin.value = { lat: p.coords.latitude, lng: p.coords.longitude }
    within.value = Math.round(p.coords.accuracy)
    emit('within', within.value)
    pasting.value = false
    finding.value = false
  }, (e) => {
    finding.value = false
    problem.value = e.code === e.PERMISSION_DENIED ? 'Your phone isn\'t sharing where you are. Allow location for this site' + orPaste : 'I couldn\'t find you. Step into the open and try again' + orPaste
  }, { enableHighAccuracy: true, timeout: 30_000, maximumAge: 0 })
}
function usePasted() {
  const p = parsePin(pasted.value)
  if (!p) { problem.value = 'Paste it as two numbers, like 6.20361, 0.08912.'; return }
  pin.value = p
  within.value = null
  emit('within', null)
  pasting.value = false
  problem.value = ''
}
defineExpose({ locate })
</script>

<template>
  <div>
    <div v-if="pin && !pasting" class="where" :class="{ off }">
      <ScoutIcon name="pin" />
      <p><b>{{ words }}</b><span class="sub">{{ within != null ? `Your phone is sure to within ${within} m` : pinWords(pin) }}</span></p>
      <button type="button" class="link" :disabled="finding" @click="locate">{{ finding ? 'Finding…' : 'Again' }}</button>
    </div>
    <button v-else-if="!pasting" type="button" class="wide" :disabled="finding" @click="locate"><ScoutIcon name="locate" />{{ finding ? 'Finding you…' : stand ?? 'I\'m standing here' }}</button>
    <div v-if="pasting" class="paste">
      <label class="field"><span>Pin from Google Maps</span><input v-model="pasted" type="text" inputmode="text" autocomplete="off" placeholder="6.20361, 0.08912"></label>
      <button type="button" class="wide mt" @click="usePasted">Use this pin</button>
    </div>
    <p v-if="here && within != null && within > 100" class="problem" role="status">Your phone isn't sure enough where you are. Stand in the open and tap Again.</p>
    <button v-if="!here" type="button" class="link" @click="pasting = !pasting; problem = ''">{{ pasting ? 'Use where I am' : 'I\'m not there now: paste a pin' }}</button>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
  </div>
</template>

<style scoped>
.where { display: flex; align-items: center; gap: 0.75rem; padding: 0.75rem 0.875rem; border: 2px solid var(--ds-success); border-radius: 0.75rem; background: var(--ds-surface-raised); }
.where svg { flex: none; font-size: 1.5rem; color: var(--ds-success); }
.where.off { border-color: var(--ds-danger); }
.where.off svg { color: var(--ds-danger); }
.where p { flex: 1; min-width: 0; display: grid; }
</style>
