<script setup lang="ts">
/**
 * Add a prospect (#1103, D443), standing at its gate: what they offer, the
 * name, where it is, a photo and who to ask for. Only the first three are
 * needed. Nothing here waits for signal: the area and a repeat of one of
 * their own are worked out on the phone, and the server checks both again.
 */
import { areaFor, checkProspect, parsePin, PROSPECT_CATEGORIES, PROSPECT_LIMITS, sameProspect, type Pin, type ProspectCategory, type ProspectFields } from '../../shared/utils/scouts'
import type { AddInput, ScoutHome } from '../utils/scoutStore'

const props = defineProps<{ home: ScoutHome, from?: AddInput | null, photo?: Blob | null, saving: boolean }>()
const emit = defineEmits<{ save: [fields: ProspectFields, photo: Blob | null], close: [] }>()

const category = ref<ProspectCategory | ''>((props.from?.category as ProspectCategory) ?? '')
const name = ref(props.from?.name ?? '')
const contactName = ref(props.from?.contactName ?? '')
const contactPhone = ref(props.from?.contactPhone ?? '')
const note = ref(props.from?.note ?? '')
const kinds = Object.entries(PROSPECT_CATEGORIES) as Array<[ProspectCategory, string]>

/* ---- the pin ---- */
const pin = ref<Pin | null>(props.from ? { lat: props.from.lat, lng: props.from.lng } : null)
/** How sure the phone is, in metres; null for a pin that was pasted or kept */
const within = ref<number | null>(null)
const finding = ref(false)
const pinProblem = ref('')
const pasting = ref(false)
const pasted = ref('')
function locate() {
  pinProblem.value = ''
  if (!('geolocation' in navigator)) { pinProblem.value = 'This phone can\'t say where it is. Paste the pin instead.'; pasting.value = true; return }
  finding.value = true
  navigator.geolocation.getCurrentPosition((p) => {
    pin.value = { lat: p.coords.latitude, lng: p.coords.longitude }
    within.value = Math.round(p.coords.accuracy)
    pasting.value = false
    finding.value = false
  }, (e) => {
    finding.value = false
    pinProblem.value = e.code === e.PERMISSION_DENIED ? 'Your phone isn\'t sharing where you are. Allow location for this site, or paste the pin.' : 'I couldn\'t find you. Step into the open and try again, or paste the pin.'
  }, { enableHighAccuracy: true, timeout: 30_000, maximumAge: 0 })
}
function usePasted() {
  const p = parsePin(pasted.value)
  if (!p) { pinProblem.value = 'Paste it as two numbers, like 6.20361, 0.08912.'; return }
  pin.value = p
  within.value = null
  pasting.value = false
  pinProblem.value = ''
}
const area = computed(() => pin.value ? areaFor(pin.value, props.home.areas, props.home.edgeMetres) : null)

/* ---- the photo ---- */
const photo = shallowRef<Blob | null>(props.photo ?? null)
const photoUrl = ref('')
const photoProblem = ref('')
watch(photo, (b) => {
  if (photoUrl.value) URL.revokeObjectURL(photoUrl.value)
  photoUrl.value = b ? URL.createObjectURL(b) : ''
})
onMounted(() => { if (photo.value) photoUrl.value = URL.createObjectURL(photo.value) })
onBeforeUnmount(() => { if (photoUrl.value) URL.revokeObjectURL(photoUrl.value) })
async function pick(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  photoProblem.value = ''
  try { photo.value = await smallerPhoto(file) }
  catch { photoProblem.value = 'That photo didn\'t open. Take it again.' }
}

/* ---- save ---- */
const problem = ref('')
const already = computed(() => {
  const c = checkProspect({ name: 'xx', category: 'craft', lat: pin.value?.lat ?? 0, lng: pin.value?.lng ?? 0, contactPhone: contactPhone.value })
  if (!pin.value || 'problem' in c || !c.fields.contactPhone) return null
  const me = { ...pin.value, phone: c.fields.contactPhone }
  return props.home.prospects.find(p => p.id !== props.from?.id && sameProspect(me, { lat: p.lat, lng: p.lng, phone: p.contactPhone }, props.home.duplicateMetres)) ?? null
})
function save() {
  const c = checkProspect({ name: name.value, category: category.value, lat: pin.value?.lat ?? Number.NaN, lng: pin.value?.lng ?? Number.NaN, contactName: contactName.value, contactPhone: contactPhone.value, note: note.value })
  problem.value = 'problem' in c ? c.problem : already.value ? `You already have this one: ${already.value.name}.` : !area.value ? 'That pin is outside your open areas.' : ''
  if (!problem.value && 'fields' in c) emit('save', c.fields, photo.value)
}
</script>

<template>
  <form class="add" novalidate @submit.prevent="save">
    <header class="bar">
      <button type="button" class="icon" aria-label="Back to your prospects" @click="emit('close')"><ScoutIcon name="back" /></button>
      <h1>{{ from ? 'Change it' : 'Add a prospect' }}</h1>
    </header>

    <fieldset>
      <legend>What do they offer?</legend>
      <div class="kinds">
        <label v-for="[key, label] in kinds" :key="key" :class="{ on: category === key }">
          <input v-model="category" type="radio" name="category" :value="key" class="sr-only">
          <ScoutIcon :name="key" /><span>{{ label }}</span>
        </label>
      </div>
    </fieldset>

    <label class="field"><span>Name</span><input v-model="name" type="text" autocomplete="off" autocapitalize="words" :maxlength="PROSPECT_LIMITS.name"></label>

    <section aria-labelledby="where-h">
      <h2 id="where-h">Where is it?</h2>
      <div v-if="pin && !pasting" class="where" :class="{ off: !area }">
        <ScoutIcon name="pin" />
        <p><b>{{ area ? area.name : 'Outside your open areas' }}</b><span class="sub">{{ within != null ? `Your phone is sure to within ${within} m` : pinWords(pin) }}</span></p>
        <button type="button" class="link" :disabled="finding" @click="locate">{{ finding ? 'Finding…' : 'Again' }}</button>
      </div>
      <button v-else-if="!pasting" type="button" class="wide" :disabled="finding" @click="locate"><ScoutIcon name="locate" />{{ finding ? 'Finding you…' : 'I\'m standing here' }}</button>
      <div v-if="pasting" class="paste">
        <label class="field"><span>Pin from Google Maps</span><input v-model="pasted" type="text" inputmode="text" autocomplete="off" placeholder="6.20361, 0.08912"></label>
        <button type="button" class="wide" @click="usePasted">Use this pin</button>
      </div>
      <button type="button" class="link" @click="pasting = !pasting; pinProblem = ''">{{ pasting ? 'Use where I am' : 'I\'m not there now: paste a pin' }}</button>
      <p v-if="pinProblem" class="problem" role="alert">{{ pinProblem }}</p>
    </section>

    <section aria-labelledby="photo-h">
      <h2 id="photo-h">A photo <span class="opt">if you can</span></h2>
      <div v-if="photoUrl" class="shot">
        <img :src="photoUrl" alt="The photo you took">
        <button type="button" class="link" @click="photo = null">Take it off</button>
      </div>
      <label v-else class="wide"><ScoutIcon name="camera" />Take a photo<input type="file" accept="image/*" capture="environment" class="sr-only" @change="pick"></label>
      <p v-if="photoProblem" class="problem" role="alert">{{ photoProblem }}</p>
    </section>

    <section aria-labelledby="who-h">
      <h2 id="who-h">Who to ask for <span class="opt">if you know</span></h2>
      <label class="field"><span>Their name</span><input v-model="contactName" type="text" autocomplete="off" autocapitalize="words" :maxlength="PROSPECT_LIMITS.contactName"></label>
      <label class="field"><span>Their phone</span><input v-model="contactPhone" type="tel" inputmode="tel" autocomplete="off" placeholder="024 123 4567"></label>
      <p v-if="already" class="problem" role="status">You already have this one: {{ already.name }}.</p>
      <label class="field"><span>Note to yourself</span><textarea v-model="note" rows="2" :maxlength="PROSPECT_LIMITS.note" /></label>
    </section>

    <div class="dock">
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <button type="submit" class="big" :disabled="saving">Save</button>
    </div>
  </form>
</template>

<style scoped>
.add { display: grid; gap: 1.5rem; padding: 0 1rem 8rem; }
.bar { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; gap: 0.25rem; margin: 0 -1rem; padding: 0.375rem 0.5rem; background: var(--ds-surface-raised); border-bottom: 1px solid var(--ds-line); }
.bar h1 { font-size: 1.125rem; font-weight: 800; }
.icon { display: grid; place-items: center; width: 3rem; height: 3rem; font-size: 1.375rem; border-radius: 0.75rem; }
legend, h2 { margin-bottom: 0.625rem; font-size: 1.0625rem; font-weight: 800; }
.opt { font-size: 0.875rem; font-weight: 500; color: var(--ds-ink-muted); }
.kinds { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0.5rem; }
.kinds label { display: grid; justify-items: center; align-content: center; gap: 0.375rem; min-height: 4.75rem; padding: 0.5rem 0.125rem; border: 1px solid var(--ds-line-strong); border-radius: 0.75rem; background: var(--ds-surface-raised); font-size: 0.8125rem; font-weight: 600; line-height: 1.15; text-align: center; cursor: pointer; }
.kinds svg { font-size: 1.5rem; }
.kinds label.on { border-color: var(--ds-primary); background: var(--ds-primary); color: var(--ds-on-primary); }
.kinds label:has(input:focus-visible), label.wide:has(input:focus-visible) { outline: 3px solid var(--ds-focus); outline-offset: 2px; }
.field { display: grid; gap: 0.375rem; margin-top: 0.75rem; font-size: 0.9375rem; font-weight: 600; }
.add > .field { margin-top: 0; }
.add > .field > span { font-size: 1.0625rem; font-weight: 800; }
.field input, .field textarea { width: 100%; min-height: 3.25rem; padding: 0.625rem 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: 0.75rem; background: var(--ds-surface-raised); font-size: 1rem; font-weight: 500; color: var(--ds-ink); }
.wide { display: flex; align-items: center; justify-content: center; gap: 0.625rem; width: 100%; min-height: 3.25rem; border: 1px solid var(--ds-line-strong); border-radius: 0.75rem; background: var(--ds-surface-raised); font-size: 1rem; font-weight: 700; cursor: pointer; }
.wide svg { font-size: 1.25rem; color: var(--ds-primary); }
.paste .wide { margin-top: 0.625rem; }
.where { display: flex; align-items: center; gap: 0.75rem; padding: 0.75rem 0.875rem; border: 2px solid var(--ds-success); border-radius: 0.75rem; background: var(--ds-surface-raised); }
.where svg { flex: none; font-size: 1.5rem; color: var(--ds-success); }
.where.off { border-color: var(--ds-danger); }
.where.off svg { color: var(--ds-danger); }
.where p { flex: 1; min-width: 0; display: grid; }
.sub { font-size: 0.875rem; color: var(--ds-ink-muted); }
.link { min-height: 2.75rem; padding: 0 0.25rem; font-size: 0.9375rem; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }
.shot { display: grid; justify-items: start; gap: 0.25rem; }
.shot img { width: 100%; max-height: 14rem; object-fit: cover; border-radius: 0.75rem; }
.problem { margin-top: 0.5rem; font-size: 0.9375rem; font-weight: 600; color: var(--ds-danger); }
.dock { position: fixed; inset: auto 0 0; z-index: 2; padding: 0.75rem 1rem calc(0.75rem + env(safe-area-inset-bottom)); border-top: 1px solid var(--ds-line); background: var(--ds-surface-raised); }
.dock > * { max-width: 32rem; margin-inline: auto; }
.dock .problem { margin: 0 auto 0.5rem; }
.big { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 3.5rem; border-radius: 0.75rem; background: var(--ds-primary); font-size: 1.0625rem; font-weight: 800; color: var(--ds-on-primary); }
.big:disabled { opacity: 0.6; }
</style>
