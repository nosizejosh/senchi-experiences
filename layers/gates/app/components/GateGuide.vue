<script setup lang="ts">
/**
 * The way to a gate, whole (#1307, design D): the words, the road up to the
 * photo, which turn round together for people coming the other way, and
 * Directions. The link's page is this; a booking opens it in a sheet. Both
 * ways round are in the page from the start, one of them hidden, so nothing
 * moves on a tap and both are there with no signal.
 */
import { gateDay, gateDayShort, gateLook, gateMissed, gatePinWords, gateWhere, hasRoad, hasTwoWays, opensTurned, turnGate, type GateView } from '../../shared/utils/gate'

const props = defineProps<{
  gate: GateView
  /** Over the heading: whose gate, and where */
  over?: string | null
  /** The heading's level */
  level?: 1 | 2
  /** The link to send on; none for a private gate */
  share?: string | null
}>()
const directions = useDirections()
const toast = useGuestToast()
const road = computed(() => hasRoad(props.gate))
const two = computed(() => hasTwoWays(props.gate))
const ways = computed(() => two.value ? [props.gate, turnGate(props.gate)] : [props.gate])
const turned = ref(0)
const { from } = useTrip()
// Kept on this phone alone: which end they start from is worked out here, never sent
onMounted(() => { if (opensTurned(props.gate, from.value)) turned.value = 1 })
const showing = ref(false)
const to = computed(() => props.gate.name ? `${props.gate.name}: the gate` : 'The gate')

async function copyPin() {
  try {
    await navigator.clipboard.writeText(gatePinWords(props.gate.pin))
    toast.add({ title: 'The pin is copied. Paste it in any maps app.' })
  }
  catch { toast.add({ title: `The pin is ${gatePinWords(props.gate.pin)}` }) }
}
</script>

<template>
  <div class="gg">
    <div class="gg-pad">
      <div v-if="gate.movedOn" class="gg-moved"><p class="font-extrabold">The gate moved on {{ gateDayShort(gate.movedOn) }}</p><p>This is where to go now.</p></div>
      <p v-if="over" class="gg-over">{{ over }}</p>
      <div class="gg-stack">
        <div v-for="(g, i) in ways" :key="i" :class="{ 'is-off': turned !== i }" :aria-hidden="turned !== i || undefined">
          <component :is="`h${turned === i ? level ?? 1 : 6}`" class="gg-h">{{ gateWhere(g) }}</component>
          <p v-if="g.look" class="gg-look">{{ gateLook(g) }}</p>
        </div>
      </div>
      <div v-if="two" class="gg-ways" role="group" aria-label="Which way are you coming?">
        <button v-for="(g, i) in ways" :key="i" type="button" :aria-pressed="turned === i" @click="turned = i">From {{ g.from }}</button>
      </div>
    </div>
    <div v-if="road" class="gg-stack gg-road">
      <GateRoad v-for="(g, i) in ways" :key="i" :gate="g" :off="turned !== i" :class="{ 'is-off': turned !== i }" :aria-hidden="turned !== i || undefined" @show="showing = true" />
    </div>
    <button v-else-if="gate.photo" type="button" class="gg-photo" aria-label="Fill the screen with the photo" @click="showing = true"><GatePicture :gate="gate" eager large /></button>
    <div v-if="road" class="gg-stack gg-missed">
      <p v-for="(g, i) in ways" :key="i" :class="{ 'is-off': turned !== i }" :aria-hidden="turned !== i || undefined">{{ gateMissed(g) }}</p>
    </div>
    <div class="gg-pad gg-do">
      <a :href="directions(gateWhere(gate), gate.pin, to)" class="gg-go" data-directions>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.8l9.2 9.2-9.2 9.2L2.8 12z" /><path d="M9 15v-3.5h5.5M12.5 9l2.5 2.5-2.5 2.5" /></svg>Directions
      </a>
      <p class="gg-small is-mid">Opens your phone's own maps app, at the gate itself.</p>
      <p v-if="gate.checkedOn" class="gg-ok"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>{{ gate.name ? 'Checked at the gate' : 'Pinned at the gate' }} on {{ gateDay(gate.checkedOn) }}</p>
      <div class="gg-two">
        <button type="button" @click="copyPin">Copy the pin</button>
        <ShareButton v-if="share" :url="share" :title="to" :text="`${gateWhere(gate)}.`" label="Send it on" class="gg-share" />
      </div>
    </div>
    <LazyGateShow v-if="showing" :gate="ways[turned]!" @close="showing = false">
      <a :href="directions(gateWhere(gate), gate.pin, to)" class="gg-quiet">Directions</a>
      <p class="gg-small">Your maps app opens at the pin. With no signal it draws the road only if you saved this area in it.</p>
    </LazyGateShow>
  </div>
</template>

<style scoped>
.gg { max-width: 30rem; margin-inline: auto; }
.gg-pad { padding-inline: 1rem; }
.gg-over { font-size: 0.875rem; line-height: 1.25rem; color: var(--ds-ink-muted); }
.gg-stack { display: grid; }
.gg-stack > * { grid-area: 1 / 1; }
.gg-stack > .is-off { visibility: hidden; }
.gg-h { margin-top: 0.25rem; font-size: 2.125rem; font-weight: 800; line-height: 1.09; letter-spacing: -0.03em; text-wrap: balance; overflow-wrap: anywhere; }
.gg-look { margin-top: 0.375rem; font-size: 1.125rem; font-weight: 600; line-height: 1.4; }
.gg-ways { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.25rem; margin-top: 0.875rem; padding: 0.25rem; border-radius: 999px; background: var(--ds-surface-muted); }
.gg-ways button { min-height: 2.75rem; padding: 0 0.5rem; border-radius: 999px; font-size: 0.9375rem; font-weight: 700; }
.gg-ways button[aria-pressed="true"] { background: var(--ds-ink); color: var(--ds-surface-raised); }
.gg-road, .gg-photo { margin-top: 0.875rem; }
.gg-photo { display: block; width: 100%; aspect-ratio: 4 / 3; overflow: hidden; background: #dfeef0; }
.gg-missed { padding: 0.875rem 1rem 0; font-size: 0.875rem; font-weight: 600; line-height: 1.4; }
.gg-do { padding-top: 1rem; }
.gg-go { display: flex; align-items: center; justify-content: center; gap: 0.625rem; min-height: 3.25rem; border-radius: 0.75rem; background: var(--ds-primary); color: var(--ds-on-primary); font-weight: 700; }
.gg-small { margin-top: 0.5rem; font-size: 0.875rem; font-weight: 400; line-height: 1.4; color: var(--ds-ink-muted); }
.is-mid { text-align: center; }
.gg-ok { display: flex; align-items: center; gap: 0.5rem; margin-top: 0.875rem; font-size: 0.875rem; font-weight: 600; color: var(--ds-success); }
.gg-two { display: flex; gap: 0.5rem; margin-top: 0.875rem; }
.gg-two > *, .gg-quiet { flex: 1; display: flex; align-items: center; justify-content: center; min-height: 3rem; border: 1px solid var(--ds-line-strong); border-radius: 0.75rem; background: var(--ds-surface-raised); color: var(--ds-ink); font-size: 0.9375rem; font-weight: 700; }
.gg-quiet { margin-top: 1rem; }
.gg-moved { margin-bottom: 1rem; padding: 0.875rem 1rem; border-radius: var(--ds-radius-l); background: var(--ds-calm); }
.gg a:focus-visible, .gg button:focus-visible { outline: 3px solid var(--ds-focus); outline-offset: 2px; }
</style>
