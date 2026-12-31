<script setup lang="ts">
/**
 * The pin, as whoever stands at the gate sees it (#1307, canvas "When the pin
 * isn't good enough"): how sure the phone is, what to do when it isn't, a
 * pasted pin when it won't say, and a second look when it is far from the
 * town guests are told. `ready` is the pin they are content with, or null.
 */
import { straightKm } from '../../../catalogue/shared/utils/nearYou'
import { gatePinWords, readGatePin, type GatePoint } from '../../shared/utils/gate'

export interface ReadyPin extends GatePoint { within: number | null, /** The phone's own, not one that was pasted */ there: boolean }
const props = defineProps<{ sure: number, far: number, town?: ({ name: string } & GatePoint) | null, /** "Pinned where you stand" */ words?: string, /** Pinned before: said until they pin it again */ had?: boolean }>()
const ready = defineModel<ReadyPin | null>({ required: true })
const emit = defineEmits<{ stays: [] }>()
const { spot, finding, trouble, find, stop } = useStanding({ sure: () => props.sure })
const anyway = ref(false)
const farYes = ref(false)
const pasting = ref(false)
const pasted = ref('')
const bad = ref(false)
const typed = ref<GatePoint | null>(null)

const now = computed<ReadyPin | null>(() => typed.value ? { ...typed.value, within: null, there: false } : spot.value ? { ...spot.value, there: true } : null)
const unsure = computed(() => !typed.value && !!spot.value && !finding.value && spot.value.within > props.sure && !anyway.value)
const farKm = computed(() => now.value && props.town ? straightKm(now.value, props.town) : 0)
const tooFar = computed(() => !!now.value && !unsure.value && farKm.value > props.far && !farYes.value)
watchEffect(() => { ready.value = now.value && !unsure.value && !tooFar.value && !(finding.value && spot.value && spot.value.within > props.sure) ? now.value : null })

function again() {
  typed.value = null
  anyway.value = farYes.value = pasting.value = false
  find(true)
}
function usePasted() {
  const p = readGatePin(pasted.value)
  bad.value = !p
  if (!p) return
  typed.value = p
  farYes.value = pasting.value = false
}
/** Pinned before, and it hasn't moved: whatever was tried is left */
function stays() {
  stop()
  spot.value = typed.value = null
  trouble.value = null
  pasting.value = anyway.value = farYes.value = false
  emit('stays')
}
/** A pin is being looked for, or was and isn't good enough yet */
const trying = computed(() => !ready.value && (finding.value || pasting.value || !!trouble.value || !!now.value))
defineExpose({ find, again, trying })
</script>

<template>
  <div class="spot" aria-live="polite">
    <div v-if="pasting || (trouble && !typed && !spot)" class="box">
      <p><b>{{ pasting ? 'Paste the pin from your maps app' : trouble === 'off' ? 'Your phone isn\'t sharing where you are' : 'I couldn\'t find you' }}</b></p>
      <p v-if="!pasting" class="soft">{{ trouble === 'off' ? 'Allow location for this site, or paste the pin from your maps app.' : 'Step into the open and try again, or paste the pin from your maps app.' }}</p>
      <label class="mt">Pin<input v-model="pasted" type="text" autocomplete="off" placeholder="6.20361, 0.08912" :aria-invalid="bad" @input="bad = false"></label>
      <p v-if="bad" class="bad" role="alert">Paste it as two numbers, like 6.20361, 0.08912.</p>
      <div class="two"><button type="button" class="quiet" @click="usePasted">Use this pin</button><button type="button" class="quiet" @click="again">Try again</button></div>
    </div>
    <div v-else-if="unsure" class="box">
      <div class="where is-unsure"><GateIcon name="pin" /><p><b>Only sure to within {{ spot!.within }} m</b><span class="soft">That could be your neighbour's gate.</span></p></div>
      <p class="mt">Step out from under the roof or the trees, wait a moment, and try again.</p>
      <div class="two"><button type="button" class="main" @click="again">Try again</button><button type="button" class="quiet" @click="anyway = true">Use it anyway</button></div>
    </div>
    <div v-else-if="tooFar" class="box">
      <p><b>This is {{ Math.round(farKm) }} km from {{ town!.name }}</b></p>
      <p class="soft">Guests are told {{ town!.name }}. {{ typed ? 'Is this the right pin?' : 'Are you standing at the gate now?' }}</p>
      <div class="two"><button type="button" class="main" @click="farYes = true">{{ typed ? 'Yes, use it' : 'Yes, pin it here' }}</button><button type="button" class="quiet" @click="typed ? (typed = null, pasting = true) : (spot = null)">No, not yet</button></div>
    </div>
    <div v-else-if="now" class="where"><GateIcon name="pin" /><p><b>{{ typed ? 'Pinned' : words ?? 'Pinned where you stand' }}</b><span class="soft">{{ typed ? gatePinWords(typed) : finding && spot!.within > sure ? `Finding you: sure to within ${spot!.within} m so far` : `Your phone is sure to within ${spot!.within} m` }}</span></p><button type="button" class="again" @click="again">Again</button></div>
    <div v-else-if="finding" class="where is-finding"><GateIcon name="pin" /><p><b>Finding where you stand…</b><span class="soft">Stay in the open for a moment.</span></p></div>
    <div v-else-if="had" class="where"><GateIcon name="pin" /><p><b>Pinned</b><span class="soft">Pin it again if the gate has moved.</span></p><button type="button" class="again" @click="again">Again</button></div>
    <div v-else class="none"><button type="button" class="quiet is-wide" @click="find(true)"><GateIcon name="pin" />I'm standing at it</button><button type="button" class="again" @click="pasting = true">I'm not there now: paste a pin</button></div>
    <button v-if="had && (now || finding || trouble || pasting)" type="button" class="again" @click="stays">The gate hasn't moved</button>
  </div>
</template>

<style scoped>
.box { padding: 1rem; border: 1px solid var(--ds-line); border-radius: 1.125rem; background: var(--ds-surface-raised); }
.where { display: flex; align-items: center; gap: 0.75rem; padding: 0.75rem 0.875rem; border: 2px solid var(--ds-success); border-radius: 0.75rem; background: var(--ds-surface-raised); }
.where svg { flex: none; color: var(--ds-success); }
.where p { flex: 1; min-width: 0; display: grid; line-height: 1.3; }
.is-unsure { border-color: var(--ds-warning); }
.is-unsure svg { color: var(--ds-warning); }
.is-finding { border-color: var(--ds-line-strong); }
.is-finding svg { color: var(--ds-ink-muted); }
.soft { font-size: 0.875rem; color: var(--ds-ink-muted); }
.mt { margin-top: 0.75rem; }
label { display: grid; gap: 0.375rem; font-size: 0.9375rem; font-weight: 700; }
input { width: 100%; min-height: 3.25rem; padding: 0.625rem 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: 0.75rem; background: var(--ds-surface-raised); font-size: 1rem; font-weight: 500; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; margin-top: 0.875rem; }
.none { display: grid; justify-items: center; }
.main, .quiet { display: flex; align-items: center; justify-content: center; gap: 0.5rem; min-height: 3.25rem; padding: 0 0.625rem; border: 1px solid var(--ds-line-strong); border-radius: 0.75rem; background: var(--ds-surface-raised); font-size: 0.9375rem; font-weight: 700; }
.main { border-color: var(--ds-primary); background: var(--ds-primary); color: var(--ds-on-primary); }
.is-wide { width: 100%; }
.again { min-height: 2.75rem; padding: 0 0.25rem; font-size: 0.875rem; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }
.bad { margin-top: 0.5rem; font-size: 0.875rem; font-weight: 600; color: var(--ds-danger); }
button:focus-visible, input:focus-visible { outline: 3px solid var(--ds-focus); outline-offset: 2px; }
</style>
