<script setup lang="ts">
/**
 * Add a prospect (#1103, D443), standing at its gate: what they offer, the
 * name, where it is, a photo and who to ask for. Only the first three are
 * needed. Nothing here waits for signal: the area and a repeat of one of
 * their own are worked out on the phone, and the server checks both again.
 * Also puts one right (`from`), whose photos are in its pack. Started from a
 * place on somebody else's map (`starter`, #1306), that is shown above the
 * form and never filled in: the name, pin and phone are the scout's own to find.
 */
import { BASE_KINDS, type StarterPlace } from '../../shared/utils/basePlaces'
import { areaFor, checkProspect, FIRST_CATEGORIES, PROSPECT_LIMITS, sameProspect, type Pin, type ProspectCategory, type ProspectFields, type ProspectInput, type ProspectView } from '../../shared/utils/scouts'
import type { ScoutHome } from '../utils/scoutStore'

const props = defineProps<{ home: ScoutHome, prospects: ProspectView[], from?: ProspectInput & { id: string } | null, /** Added already: its area is the server's to judge */ there?: boolean, starter?: StarterPlace | null }>()
const emit = defineEmits<{ save: [fields: ProspectFields, photo: Blob | null], close: [] }>()

const name = ref(props.from?.name ?? '')
const contactName = ref(props.from?.contactName ?? '')
const contactPhone = ref(props.from?.contactPhone ?? '')
const note = ref(props.from?.note ?? '')
const categories = computed(() => props.home.categories ?? FIRST_CATEGORIES)
/** The kind we'd guess from the map's own, when it is one of ours */
const guess = props.starter ? BASE_KINDS[props.starter.kind]?.category : null
const category = ref<ProspectCategory | ''>(props.from?.category ?? (categories.value.some(c => c.key === guess && !c.retired) ? guess! : ''))
// Those there are to choose from, and the one it has already
const kinds = computed(() => categories.value.filter(c => !c.retired || c.key === props.from?.category))
const pin = ref<Pin | null>(props.from ? { lat: props.from.lat, lng: props.from.lng } : null)
const area = computed(() => pin.value ? areaFor(pin.value, props.home.areas, props.home.edgeMetres) : null)

const photo = shallowRef<Blob | null>(null)
const photoUrl = ref('')
const photoProblem = ref('')
watch(photo, (b) => {
  if (photoUrl.value) URL.revokeObjectURL(photoUrl.value)
  photoUrl.value = b ? URL.createObjectURL(b) : ''
})
onBeforeUnmount(() => { if (photoUrl.value) URL.revokeObjectURL(photoUrl.value) })
function pick(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  photoProblem.value = ''
  photo.value = file
}
function unopened() {
  photo.value = null
  photoProblem.value = 'That photo didn\'t open. Take it again.'
}

const problem = ref('')
const already = computed(() => {
  const c = checkProspect({ name: 'xx', category: 'craft', lat: pin.value?.lat ?? 0, lng: pin.value?.lng ?? 0, contactPhone: contactPhone.value })
  if (!pin.value || 'problem' in c || !c.fields.contactPhone) return null
  const me = { ...pin.value, phone: c.fields.contactPhone }
  return props.prospects.find(p => p.id !== props.from?.id && sameProspect(me, { lat: p.lat, lng: p.lng, phone: p.contactPhone }, props.home.duplicateMetres)) ?? null
})
function save() {
  const c = checkProspect({ name: name.value, category: category.value, lat: pin.value?.lat ?? Number.NaN, lng: pin.value?.lng ?? Number.NaN, contactName: contactName.value, contactPhone: contactPhone.value, note: note.value }, categories.value)
  problem.value = 'problem' in c ? c.problem : already.value ? `You already have this one: ${already.value.name}.` : !area.value && !props.there ? 'That pin is outside your open areas.' : ''
  if (problem.value || !('fields' in c)) return
  emit('save', c.fields, photo.value)
}
</script>

<template>
  <form class="page" novalidate @submit.prevent="save" @input="problem = ''">
    <header class="bar">
      <button type="button" class="icon" aria-label="Back" @click="emit('close')"><ScoutIcon name="back" /></button>
      <h1 tabindex="-1">{{ from ? 'Change it' : 'Add a prospect' }}</h1>
    </header>

    <section v-if="starter" class="card starter" aria-labelledby="starter-h">
      <h2 id="starter-h">{{ starter.name }}</h2>
      <p class="sub">{{ starterWords(starter) }}. Nobody has checked this. The name or the pin can be wrong.</p>
      <a :href="`https://www.google.com/maps/dir/?api=1&destination=${starter.lat},${starter.lng}`" target="_blank" rel="noopener" class="wide mt"><ScoutIcon name="pin" />Directions</a>
      <p class="sub mt">Once you are there, fill this in from what you see.</p>
      <ScoutCredit class="mt" />
    </section>

    <fieldset>
      <legend>What do they offer?</legend>
      <div class="kinds">
        <label v-for="k in kinds" :key="k.key" :class="{ on: category === k.key }">
          <input v-model="category" type="radio" name="category" :value="k.key" class="sr-only">
          <ScoutIcon :name="k.key" /><span>{{ k.name }}</span>
        </label>
      </div>
    </fieldset>

    <label class="field is-top"><span>Name</span><span v-if="starter" class="sub">As they write it themselves, on the sign.</span><input v-model="name" type="text" autocomplete="off" autocapitalize="words" :maxlength="PROSPECT_LIMITS.name"></label>

    <section aria-labelledby="where-h">
      <h2 id="where-h">Where is it?</h2>
      <ScoutPin v-model="pin" :words="area?.name ?? 'Outside your open areas'" :off="!area" />
    </section>

    <section v-if="!from" aria-labelledby="photo-h">
      <h2 id="photo-h">A photo <span class="opt">if you can</span></h2>
      <div v-if="photoUrl" class="shot">
        <img :src="photoUrl" alt="The photo you took" @error="unopened">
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
      <button type="submit" class="big">Save</button>
    </div>
  </form>
</template>

<style scoped>
.starter { margin-top: 1rem; }
.starter h2 { margin-bottom: 0.25rem; overflow-wrap: anywhere; }
.kinds { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0.5rem; }
.kinds label { display: grid; justify-items: center; align-content: center; gap: 0.375rem; min-height: 4.75rem; padding: 0.5rem 0.125rem; border: 1px solid var(--ds-line-strong); border-radius: 0.75rem; background: var(--ds-surface-raised); font-size: 0.8125rem; font-weight: 600; line-height: 1.15; text-align: center; cursor: pointer; }
.kinds svg { font-size: 1.5rem; }
.kinds label.on { border-color: var(--ds-primary); background: var(--ds-primary); color: var(--ds-on-primary); }
.shot { display: grid; justify-items: start; gap: 0.25rem; }
.shot img { width: 100%; max-height: 14rem; object-fit: cover; border-radius: 0.75rem; }
</style>
