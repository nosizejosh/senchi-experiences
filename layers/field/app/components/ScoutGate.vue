<script setup lang="ts">
/**
 * Where guests meet them (#1103, #1307, design D): the scout walks it the way
 * a guest arrives, the landmark first and then the gate, so both pins are
 * taken, with one photo of the gate. The landmark's pin can be skipped. All
 * of it is kept on the phone, signal or none.
 */
import { gateLook, gateMetres, gateWhere, checkGateWords, GATE_LIMITS } from '../../../gates/shared/utils/gate'
import { roadEnds, endChoices } from '../../../gates/shared/utils/roadEnds'
import type { WhereSaid } from '../../../gates/app/components/GateWhere.vue'
import type { FieldPhotoView, PackFields, PackGate } from '../../shared/utils/packs'
import type { ShownProspect } from '../../shared/utils/phoneQueue'
import type { Pin } from '../../shared/utils/scouts'

const props = defineProps<{ pack: PackFields, prospect: ShownProspect, slug: string, locked: boolean, taking: boolean, problem?: { field: string, words: string } | null }>()
const emit = defineEmits<{ photo: [file: Blob], off: [photo: FieldPhotoView] }>()
const answers = defineModel<Pick<PackFields, 'meeting' | 'meetingNote' | 'gate'>>({ required: true })

const g = props.pack.gate
const landmark = ref(g?.landmark ?? '')
const landmarkPin = ref<Pin | null>(g?.landmarkPin ?? null)
const landmarkWithin = ref<number | null>(g?.landmarkWithin ?? null)
const meeting = ref<Pin | null>(props.pack.meeting)
const within = ref<number | null>(g?.within ?? null)
const on = ref<string | null>(g?.on ?? null)
const look = ref(props.pack.meetingNote ?? '')
const near = meeting.value ?? { lat: props.prospect.lat, lng: props.prospect.lng }
const said = ref<WhereSaid>({ place: g?.place ?? null, side: g?.side ?? null, from: g?.from ?? null, to: g?.to ?? null, ...(g?.from ? {} : roadEnds(near)) })
const towns = endChoices(near)
const skipped = ref(false)
const spot = ref(g?.spot ?? { x: 50, y: 50 })
const to = (x: number, y: number) => { spot.value = { x: Math.round(Math.min(Math.max(x, 0), 100)), y: Math.round(Math.min(Math.max(y, 0), 100)) } }
function tapAt(e: MouseEvent) {
  // A key's click has no place
  if (!e.detail) return
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
  to((e.clientX - box.left) / box.width * 100, (e.clientY - box.top) / box.height * 100)
}
const STEPS: Record<string, [number, number]> = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }
function key(e: KeyboardEvent) {
  const by = STEPS[e.key]
  if (!by) return
  e.preventDefault()
  to(spot.value.x + by[0], spot.value.y + by[1])
}
const shot = computed(() => props.prospect.photos.find(p => p.kind === 'gate') ?? null)
const metres = computed(() => meeting.value ? gateMetres(meeting.value, landmarkPin.value, (within.value ?? 0) + (landmarkWithin.value ?? 0)) : null)
const reads = computed(() => {
  const c = checkGateWords({ landmark: landmark.value, look: look.value.length <= GATE_LIMITS.look ? look.value : null, ...said.value }, { road: true })
  return 'words' in c ? `${gateWhere({ ...c.words, metres: metres.value })}. ${gateLook(c.words)}`.trim() : null
})
watchEffect(() => {
  const gate: PackGate | null = landmark.value.trim() || g
    ? { landmark: landmark.value, landmarkPin: landmarkPin.value, landmarkWithin: landmarkWithin.value, ...said.value, within: within.value, on: on.value, spot: shot.value ? spot.value : null }
    : null
  answers.value = { meeting: meeting.value, meetingNote: look.value, gate }
})
/** The phone's own answer: it is where they stand, today. A pasted pin says neither */
function stood(metres: number | null) {
  within.value = metres
  on.value = metres == null ? null : new Date().toISOString().slice(0, 10)
}
const gatePin = useTemplateRef<{ locate: () => void }>('gatePin')
function pick(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) emit('photo', file)
}
</script>

<template>
  <div class="walk">
    <section class="stop">
      <span class="dot" :class="{ done: landmark && (landmarkPin || skipped) }" aria-hidden="true"><ScoutIcon v-if="landmark && landmarkPin" name="check" /><template v-else>1</template></span>
      <label class="field"><span>The place everybody knows</span><input v-model="landmark" type="text" autocomplete="off" :maxlength="GATE_LIMITS.landmark" placeholder="Total station" :disabled="locked"></label>
      <p v-if="problem?.field === 'landmark'" class="problem" role="alert">{{ problem.words }}</p>
      <template v-if="landmark.trim() && !locked">
        <ScoutPin v-if="!skipped || landmarkPin" v-model="landmarkPin" :stand="`I'm at ${landmark.trim()}`" words="Pinned" class="mt" @within="m => { landmarkWithin = m }" />
        <button v-if="!landmarkPin" type="button" class="link" @click="skipped = !skipped">{{ skipped ? 'Pin it after all' : 'Skip its pin' }}</button>
        <p v-if="skipped && !landmarkPin" class="sub">Guests read "just after", with no metres.</p>
      </template>
    </section>
    <p v-if="metres" class="metres">{{ metres }} m to their gate</p>
    <section class="stop">
      <span class="dot" :class="{ done: meeting }" aria-hidden="true"><ScoutIcon v-if="meeting" name="check" /><template v-else>2</template></span>
      <h2>Their gate, from the road</h2>
      <button v-if="shot" type="button" class="shot" :disabled="locked" aria-label="Where the gate is in the photo. Tap it to move the ring, or use the arrow keys." @click="tapAt" @keydown="key">
        <ScoutPhoto :slug="slug" :prospect="prospect.id" :photo="shot" alt="" whole /><span class="ring" aria-hidden="true" :style="{ left: `${spot.x}%`, top: `${spot.y}%` }" />
      </button>
      <p v-if="shot && !locked" class="under"><span class="sub">Tap the photo to move the ring.</span><button type="button" class="link" @click="emit('off', shot)">Take it off</button></p>
      <label v-if="!shot && !locked" class="wide"><ScoutIcon name="camera" />{{ taking ? 'Keeping it…' : 'Take its photo' }}<input type="file" accept="image/*" capture="environment" class="sr-only" :disabled="taking" @click="!meeting && gatePin?.locate()" @change="pick"></label>
      <ScoutPin v-if="!locked" ref="gatePin" v-model="meeting" stand="I'm at their gate" :words="shot ? 'Pinned with the photo' : 'Guests meet here'" class="mt" @within="stood" />
    </section>
  </div>
  <template v-if="landmark.trim()">
    <fieldset :disabled="locked"><GateWhere v-model="said" whose="their gate is:" :towns="towns" :problem="problem && ['place', 'side', 'from', 'to'].includes(problem.field) ? problem.words : undefined" /></fieldset>
  </template>
  <label class="field is-top"><span>What should guests look for, or do?</span><span class="sub">One line</span><input v-model="look" type="text" autocomplete="off" :maxlength="GATE_LIMITS.look" placeholder="Blue gate. Hoot twice." :disabled="locked"></label>
  <p v-if="reads" class="card"><span class="sub">Guests will read</span><b>{{ reads }}</b></p>
  <p v-if="!locked" class="card"><b>Ask them first:</b> may guests see this photo? Their link starts working when they go on sale.</p>
</template>

<style scoped>
.walk { position: relative; display: grid; gap: 1rem; }
.walk::before { content: ''; position: absolute; left: 0.875rem; top: 1.25rem; bottom: 3rem; width: 0.5rem; border-radius: 0.25rem; background: repeating-linear-gradient(var(--ds-line-strong) 0 0.625rem, transparent 0.625rem 1.125rem); }
.stop { position: relative; display: grid; gap: 0.375rem; padding-left: 3.25rem; }
.dot { position: absolute; left: 0; top: 0; display: grid; place-items: center; width: 2.25rem; height: 2.25rem; border: 2px solid var(--ds-line-strong); border-radius: 50%; background: var(--ds-surface-raised); font-weight: 800; }
.dot.done { border-color: var(--ds-success); background: var(--ds-success); color: #fff; }
.metres { padding-left: 3.25rem; font-weight: 800; }
.shot { position: relative; display: block; width: 100%; overflow: hidden; border-radius: 0.75rem; touch-action: manipulation; }
.shot:focus-visible { outline: 3px solid var(--ds-focus); outline-offset: 2px; }
.ring { position: absolute; width: 36%; aspect-ratio: 1; transform: translate(-50%, -50%); border: 3px solid #fff; border-radius: 50%; box-shadow: 0 0 0 2px rgb(34 34 34 / 0.55), inset 0 0 0 2px rgb(34 34 34 / 0.35); pointer-events: none; }
.under { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; }
.card b { display: block; }
.card b + b { margin-top: 0.25rem; }
</style>
