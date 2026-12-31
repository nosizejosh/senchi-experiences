<script setup lang="ts">
/**
 * A partner pins its gate, standing at it (#1307, design D): one photo, which
 * takes the pin with it, two short answers and two taps. Under a minute. Then
 * the link, and only then the landmark's own pin, for the metres. The same
 * page signed in and from a link we sent; `send` is the way out of each.
 */
import { checkGateWords, GATE_LIMITS, gateLook, gateWhere, type GateWords } from '../../shared/utils/gate'
import type { PinPage } from '../../server/utils/pinPage'
import type { ReadyPin } from './GateSpot.vue'
import type { TakenPhoto } from './GatePhotoTake.vue'
import type { WhereSaid } from './GateWhere.vue'

// Vue reads a boolean nobody passed as false, and whoever has a link may pin
const props = withDefaults(defineProps<{
  page: PinPage
  /** Sends the form, or the landmark's pin; the page comes back as it is now */
  send: (what: { form: FormData } | { landmark: { lat: number, lng: number, within: number } }) => Promise<unknown>
  canEdit?: boolean
  level?: 1 | 2
}>(), { canEdit: true, level: 1 })
const gate = computed(() => props.page.gate)
const making = ref(!props.page.gate)
const photo = ref<TakenPhoto | null>(null)
const pin = ref<ReadyPin | null>(null)
const spot = useTemplateRef<{ find: (again?: boolean) => void, trying: boolean }>('spot')
/** They took a new photo and say the gate is where it was */
const stays = ref(false)
const landmark = ref('')
const look = ref('')
const said = ref<WhereSaid>({ place: null, side: null, from: null, to: null })
const towns = ref<string[]>([])
const without = ref(false)
function start() {
  const g = gate.value
  landmark.value = g?.landmark ?? ''
  look.value = g?.look ?? ''
  said.value = { place: g?.place ?? null, side: g?.side ?? null, from: g?.from ?? null, to: g?.to ?? null }
  photo.value = pin.value = null
  without.value = stays.value = false
  problem.value = null
  made.value = false
}
/* The road's two ends, from our own list, loaded only here: from their pin, else from where guests are told they are */
async function setEnds() {
  const near = pin.value ?? props.page.town
  const { endChoices, roadEnds } = await import('../../shared/utils/roadEnds')
  towns.value = endChoices(near ?? null)
  // Ours until they choose their own: the pin knows better than the town did
  const { from, to } = said.value
  if (near && (!from || (from === ours?.from && to === ours.to))) said.value = { ...said.value, ...(ours = roadEnds(near)) }
}
let ours: { from: string | null, to: string | null } | null = null
const problem = ref<{ field: string, words: string } | null>(null)
const busy = ref(false)
const made = ref(false)
onMounted(() => { start(); void setEnds() })
watch(() => !!pin.value, on => { if (on) void setEnds() })
watch([landmark, look, said, pin, photo], () => { problem.value = null })

const words = computed(() => checkGateWords({ landmark: landmark.value, look: look.value, ...said.value }, { road: true }))
/** What people will read, as soon as there is enough to say it. No metres: the landmark has no pin yet */
const reads = computed(() => 'words' in words.value ? `${gateWhere({ ...words.value.words, metres: null })}. ${gateLook(words.value.words)}`.trim() : null)
const step = computed(() => !!photo.value || without.value || !!gate.value)

const FIELD: Partial<Record<keyof GateWords, string>> = { landmark: 'gate-landmark', look: 'gate-look' }
async function save() {
  if (busy.value) return
  if (!pin.value && !gate.value) { problem.value = { field: 'pin', words: photo.value || without.value ? 'Wait for the pin, or answer what it asks above.' : 'Take the photo first.' }; return }
  // Never the new photo over the old pin unless they say so
  if (!pin.value && !stays.value && (photo.value || spot.value?.trying)) { problem.value = { field: 'pin', words: 'Wait for the pin, or say the gate hasn\'t moved.' }; return }
  const c = words.value
  if ('problem' in c) {
    problem.value = { field: c.field, words: c.problem }
    document.getElementById(FIELD[c.field] ?? 'gate-where')?.focus()
    return
  }
  busy.value = true
  const form = new FormData()
  const { lat, lng, within, there } = pin.value ?? {}
  form.set('about', JSON.stringify({ ...c.words, pin: pin.value ? { lat, lng, within } : null, there: !!there, // Somebody standing there with a new pin is right; anything else doesn't undo what was saved meanwhile
    ...(pin.value || !gate.value ? {} : { seen: props.page.version }), ...(photo.value ? { spot: photo.value.spot } : {}) }))
  if (photo.value) form.set('photo', photo.value.blob, 'gate.jpg')
  try {
    await props.send({ form })
    made.value = true
    making.value = false
    await nextTick()
    document.getElementById('gate-made')?.focus()
  }
  catch (e) { problem.value = { field: 'save', words: whatWrong(e) } }
  busy.value = false
}
const whatWrong = (e: unknown) => (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'It didn\'t go through. Keep this page open, and tap again when you have signal.'

/* ---- the landmark's own pin, offered after ---- */
const mark = useStanding({ sure: () => props.page.sureMetres })
const markProblem = ref('')
const marking = ref(false)
watch(mark.finding, async (on) => {
  if (on || !marking.value) return
  const s = mark.spot.value
  if (!s) markProblem.value = mark.trouble.value === 'off' ? 'Your phone isn\'t sharing where you are. Allow location for this site and try again.' : 'I couldn\'t find you. Step into the open and try again.'
  else if (s.within > props.page.sureMetres) markProblem.value = `Your phone is only sure to within ${s.within} m. Step into the open and try again.`
  else {
    try { await props.send({ landmark: s }) }
    catch (e) { markProblem.value = whatWrong(e) }
  }
  marking.value = false
})
function atLandmark() {
  marking.value = true
  markProblem.value = ''
  mark.find(true)
}

/* ---- the link ---- */
const url = computed(() => `${useRequestURL().origin}${props.page.link}`)
const shown = computed(() => url.value.replace(/^https?:\/\//, ''))
const copied = ref(false)
async function copy() {
  try {
    await navigator.clipboard.writeText(url.value)
    copied.value = true
    setTimeout(() => { copied.value = false }, 2500)
  }
  catch { /* the address is on the page to copy by hand */ }
}
const message = computed(() => gate.value ? `${props.page.business}: ${gateWhere({ ...gate.value })}. ${url.value}` : url.value)
</script>

<template>
  <div class="pg">
    <!-- The link, once there is a gate -->
    <template v-if="gate && !making">
      <component :is="`h${level}`" id="gate-made" tabindex="-1" class="pg-h">{{ made ? page.open ? 'Your link is ready' : 'Your gate is pinned' : 'Your gate' }}</component>
      <div class="card">
        <p class="pg-link">{{ shown }}</p>
        <p class="soft">{{ page.open ? 'Opens on any phone. No sign-in.' : 'It starts working when you go on sale. Nobody else can open it before.' }}</p>
        <template v-if="page.open">
          <a :href="`https://wa.me/?text=${encodeURIComponent(message)}`" target="_blank" rel="noopener" class="main mt">Send on WhatsApp<span class="sr-only"> (opens WhatsApp)</span></a>
          <div class="two"><button type="button" class="quiet" @click="copy">{{ copied ? 'Copied' : 'Copy link' }}</button><a :href="page.link" class="quiet">See the page</a></div>
        </template>
      </div>
      <div v-if="canEdit && gate.landmark && gate.place !== 'lane' && gate.place !== 'across' && !page.landmarkPinned" class="card">
        <p class="font-extrabold">Want it to say how many metres?</p>
        <p class="soft">Next time you pass {{ gate.landmark }}, stop there and tap this once.</p>
        <button type="button" class="quiet mt" :disabled="marking" @click="atLandmark"><GateIcon name="pin" />{{ marking ? 'Finding where you stand…' : `I'm at ${gate.landmark}` }}</button>
        <p v-if="markProblem" class="bad" role="alert">{{ markProblem }}</p>
      </div>
      <p v-else-if="gate.metres && gate.place !== 'across'" class="card" role="status"><b>{{ gate.metres }} m</b> between {{ gate.landmark }} and your gate. Your page says so now.</p>
      <GateCard :gate="gate" class="mt" />
      <template v-if="page.shows.length">
        <h2 class="pg-h2">{{ page.open ? 'It\'s also in these places now' : 'Once you\'re on sale, it\'s also here' }}</h2>
        <ul class="places">
          <li v-for="s in page.shows" :key="s.name"><GateIcon name="check" />{{ s.name }}'s page</li>
          <li><GateIcon name="check" />Your guests' message on the morning</li>
          <li><GateIcon name="check" />Their booking page, on the day</li>
        </ul>
      </template>
      <p class="soft mt">Moved your gate? Change it here. Every link you've sent shows the new one.</p>
      <button v-if="canEdit" type="button" class="quiet mt" @click="start(); making = true">Change it</button>
    </template>

    <!-- Pinning it -->
    <form v-else-if="canEdit" novalidate @submit.prevent="save">
      <component :is="`h${level}`" class="pg-h">Stand at your gate and take its photo</component>
      <GatePhotoTake v-model="photo" :had="gate?.photo ? { src: gate.photo.small, spot: gate.photo.spot } : null" class="mt" @tap="stays = false; spot?.find(true)" />
      <button v-if="!step" type="button" class="link" @click="without = true; spot?.find(true)">I can't take a photo now</button>
      <div v-show="step" class="mt"><GateSpot ref="spot" v-model="pin" :sure="page.sureMetres" :far="page.farKm" :town="page.town" :had="!!gate" @stays="stays = true" /></div>
      <p v-if="problem?.field === 'pin'" class="bad" role="alert">{{ problem.words }}</p>
      <div class="fields">
        <label for="gate-landmark">What place near you does everybody know?<input id="gate-landmark" v-model="landmark" type="text" autocomplete="off" :maxlength="GATE_LIMITS.landmark" placeholder="Total station" :aria-invalid="problem?.field === 'landmark'"></label>
        <p v-if="problem?.field === 'landmark'" class="bad" role="alert">{{ problem.words }}</p>
        <GateWhere id="gate-where" v-model="said" tabindex="-1" whose="your gate is:" :towns="towns" :problem="problem && ['place', 'side', 'from', 'to'].includes(problem.field) ? problem.words : undefined" />
        <label for="gate-look">What should they look for, or do?<small>One line</small><input id="gate-look" v-model="look" type="text" autocomplete="off" :maxlength="GATE_LIMITS.look" placeholder="Blue gate. Hoot twice." :aria-invalid="problem?.field === 'look'"></label>
        <p v-if="problem?.field === 'look'" class="bad" role="alert">{{ problem.words }}</p>
      </div>
      <div v-if="reads" class="reads"><p class="soft">People will read</p><p>{{ reads }}</p></div>
      <p v-if="problem?.field === 'save'" class="bad" role="alert">{{ problem.words }}</p>
      <button type="submit" class="main mt" :disabled="busy">{{ busy ? 'Sending…' : gate ? 'Save' : 'Make my link' }}</button>
      <p v-if="!gate" class="soft mt">Guests and drivers will see this photo. Leave out people, and anything you'd rather keep private.</p>
      <button v-if="gate" type="button" class="link" @click="making = false">Leave it as it is</button>
    </form>
    <p v-else class="card">Your gate isn't pinned yet. An owner or admin of {{ page.business }} can pin it here, on a phone at the gate.</p>
  </div>
</template>

<style scoped>
.pg { width: 100%; max-width: 28rem; }
.pg-h { font-size: 1.25rem; font-weight: 700; line-height: 1.3; letter-spacing: -0.015em; }
.pg-h:focus { outline: none; }
.pg-h2 { margin-top: 1.5rem; font-size: 1.25rem; font-weight: 700; line-height: 1.3; letter-spacing: -0.015em; }
.pg-link { font-size: 1.25rem; font-weight: 800; line-height: 1.3; overflow-wrap: anywhere; }
.card { margin-top: 0.875rem; padding: 1rem; border: 1px solid var(--ds-line); border-radius: 1.125rem; background: var(--ds-surface-raised); }
.soft { font-size: 0.875rem; line-height: 1.4; color: var(--ds-ink-muted); }
.mt { margin-top: 0.875rem; }
.main, .quiet { display: flex; align-items: center; justify-content: center; gap: 0.5rem; width: 100%; min-height: 3.25rem; padding: 0 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: 0.75rem; background: var(--ds-surface-raised); color: var(--ds-ink); font-size: 0.9375rem; font-weight: 700; text-align: center; }
.main { border-color: var(--ds-primary); background: var(--ds-primary); color: var(--ds-on-primary); font-size: 1rem; }
.main:disabled, .quiet:disabled { opacity: 0.65; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; margin-top: 0.5rem; }
.places { margin-top: 0.375rem; }
.places li { display: flex; align-items: center; gap: 0.75rem; min-height: 3rem; }
.places li + li { border-top: 1px solid var(--ds-line); }
.places svg { flex: none; width: 1.25rem; color: var(--ds-success); }
.fields { display: grid; gap: 1.125rem; margin-top: 1.25rem; }
.fields .bad { margin-top: -0.75rem; }
label { display: block; font-size: 0.9375rem; font-weight: 700; line-height: 1.4; }
small { display: block; font-size: 0.875rem; font-weight: 500; color: var(--ds-ink-muted); }
input[type="text"] { display: block; width: 100%; min-height: 3.25rem; margin-top: 0.375rem; padding: 0.625rem 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: 0.75rem; background: var(--ds-surface-raised); font-size: 1rem; font-weight: 500; }
.reads { margin-top: 1.25rem; padding: 0.875rem 1rem; border-radius: 0.75rem; background: var(--ds-surface-tint); }
.reads p + p { margin-top: 0.125rem; font-size: 1.125rem; font-weight: 700; line-height: 1.4; }
.link { min-height: 2.75rem; font-size: 0.875rem; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }
.bad { margin-top: 0.5rem; font-size: 0.875rem; font-weight: 600; color: var(--ds-danger); }
a:focus-visible, button:focus-visible, input:focus-visible { outline: 3px solid var(--ds-focus); outline-offset: 2px; }
</style>
