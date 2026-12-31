<script setup lang="ts">
/**
 * Where guests meet, on a product's page (#1307, design D): the answers a
 * partner gives at the gate, for whoever isn't there, beside what guests will
 * see; and Ask them to pin it. The partner's own gate is shown and never
 * changed here: saving makes one for this product alone. docs/manual/09-catalogue.md
 */
import { fetchProblem } from '../../../booking/shared/utils/staff'
import { checkGateWords, GATE_LIMITS, gateDay, gateLook, gatePinWords, gateWhere, readGatePin, type GatePoint, type GateView } from '../../shared/utils/gate'
import type { HostGate } from '../../server/utils/hostGate'
import type { WhereSaid } from './GateWhere.vue'

const props = defineProps<{ slug: string, product: string, canEdit: boolean }>()
const emit = defineEmits<{ saved: [] }>()
const toast = useToast()
const at = `/api/host/${props.slug}/products/${props.product}/gate`
const { data, error, refresh } = await useFetch<HostGate>(at)

const landmark = ref('')
const landmarkPin = ref('')
const look = ref('')
const pin = ref('')
const said = ref<WhereSaid>({ place: null, side: null, from: null, to: null })
const photo = ref<{ blob: Blob, url: string } | null>(null)
const photoOff = ref(false)
const file = useTemplateRef<HTMLInputElement>('file')
const dropPhoto = () => { if (photo.value) URL.revokeObjectURL(photo.value.url); photo.value = null }
function fill() {
  const d = data.value
  if (!d) return
  const g = d.page.gate
  landmark.value = g?.landmark ?? ''
  look.value = g?.look ?? ''
  pin.value = g ? gatePinWords(g.pin) : d.pin ? gatePinWords(d.pin) : ''
  landmarkPin.value = d.landmarkPin ? gatePinWords(d.landmarkPin) : ''
  said.value = { place: g?.place ?? null, side: g?.side ?? null, from: g?.from ?? d.ends.from, to: g?.from ? g.to : d.ends.to }
  dropPhoto()
  photoOff.value = false
}
watch(data, fill, { immediate: true })
onBeforeUnmount(dropPhoto)

/** What was typed, as a pin; unchanged words are the pin kept, to its last digit */
const typed = (words: string, kept: GatePoint | null | undefined): GatePoint | null | 'bad' | 'same' => !words.trim() ? null : kept && words.trim() === gatePinWords(kept) ? 'same' : readGatePin(words) ?? 'bad'
const gatePin = computed(() => typed(pin.value, data.value?.page.gate?.pin))
const markPin = computed(() => typed(landmarkPin.value, data.value?.landmarkPin))
const checked = computed(() => checkGateWords({ landmark: landmark.value, look: look.value, ...said.value }, { road: false }))
const problem = ref('')
watch([landmark, landmarkPin, look, pin, said, photo], () => { problem.value = '' })

/** What guests will see, as it is typed. Metres are the server's to say, so they stand only while both pins are as they were */
const shown = computed<GateView | null>(() => {
  const g = data.value?.page.gate
  const p = gatePin.value === 'same' ? g!.pin : gatePin.value === 'bad' ? null : gatePin.value
  if (!('words' in checked.value) || !p) return null
  const kept = photo.value ? { small: photo.value.url, large: photo.value.url, spot: null } : photoOff.value ? null : g?.photo ?? null
  return { ...checked.value.words, name: data.value!.page.business, pin: p, metres: gatePin.value === 'same' && markPin.value === 'same' && landmark.value === g?.landmark ? g.metres : null, ends: [], photo: kept, checkedOn: gatePin.value === 'same' ? g!.checkedOn : null, movedOn: null }
})

async function pick(e: Event) {
  const input = e.target as HTMLInputElement
  const f = input.files?.[0]
  input.value = ''
  if (!f) return
  const { smallerPhoto } = await import('../../../field/app/utils/scoutPhoto')
  const blob = await smallerPhoto(f, 1600).catch(() => null)
  if (!blob) { problem.value = 'That photo didn\'t open. Try another.'; return }
  dropPhoto()
  photo.value = { blob, url: URL.createObjectURL(blob) }
  photoOff.value = false
}
const saving = ref(false)
async function save() {
  const d = data.value
  if (!d) return
  if (gatePin.value === 'bad' || markPin.value === 'bad') { problem.value = 'Write a pin as Google Maps copies it: 6.20361, 0.08912.'; return }
  if (!gatePin.value) { problem.value = 'The gate needs its pin. Copy it from Google Maps, or ask them to pin it.'; return }
  if ('problem' in checked.value) { problem.value = checked.value.problem; return }
  if (checked.value.words.landmark && !checked.value.words.place) { problem.value = 'Say if the gate is before it, across from it or after it.'; return }
  const form = new FormData()
  form.set('about', JSON.stringify({
    ...checked.value.words, there: false, seen: d.page.version,
    pin: gatePin.value === 'same' ? null : gatePin.value,
    ...(markPin.value === 'same' ? {} : { landmarkPin: markPin.value }),
    ...(photoOff.value ? { photoOff: true } : {})
  }))
  if (photo.value) form.set('photo', photo.value.blob, 'gate.jpg')
  saving.value = true
  try {
    data.value = await $fetch<HostGate>(at, { method: 'POST', body: form })
    toast.add({ title: 'The gate is saved', description: 'Every link already sent shows it now.', color: 'success' })
    emit('saved')
  }
  catch (e) { problem.value = fetchProblem(e).message }
  saving.value = false
}

async function useTheirs() {
  if (!window.confirm(`Take this product's own gate off? Guests are shown ${data.value!.page.business}'s instead.`)) return
  saving.value = true
  try {
    data.value = await $fetch<HostGate>(at, { method: 'DELETE', query: { seen: data.value!.page.version } })
    toast.add({ title: 'Guests are shown the partner\'s gate now', color: 'success' })
    emit('saved')
  }
  catch (e) { problem.value = fetchProblem(e).message }
  saving.value = false
}
const asking = ref(false)
const link = ref('')
async function ask(send: boolean) {
  asking.value = true
  try {
    const r = await $fetch<{ path: string | null, to: string, sent: { channel: string, outcome: string } | null }>(`${at}/ask`, { method: 'POST', body: { send } })
    link.value = r.path ? `${location.origin}${r.path}` : ''
    const went = r.sent && ['sent', 'unclear', 'sending'].includes(r.sent.outcome)
    if (went) toast.add({ title: `Sent to ${r.to} by ${r.sent!.channel === 'sms' ? 'text' : 'WhatsApp'}`, color: 'success' })
    else if (r.sent) toast.add({ title: r.sent.outcome === 'held' ? 'Held: messages aren\'t going out yet' : 'It didn\'t go', description: r.path ? 'Copy the link below and send it yourself.' : 'Tap Make a link and send it yourself. It pins the gate for this product alone.', color: 'warning' })
    await refresh()
  }
  catch (e) { toast.add({ title: 'Not sent', description: fetchProblem(e).message, color: 'error' }) }
  asking.value = false
}
async function copy(url: string) {
  try {
    await navigator.clipboard.writeText(url)
    toast.add({ title: 'Copied', color: 'success' })
  }
  catch { toast.add({ title: 'Copying isn\'t allowed here', description: 'Select the link and copy it.', color: 'warning' }) }
}
const publicUrl = computed(() => data.value ? `${useRequestURL().origin}${data.value.page.link}` : '')
const by = { partner: 'the partner', scout: 'our scout', host: 'your team', guest: '' } as Record<string, string>
</script>

<template>
  <UCard id="gate">
    <template #header>
      <h2 class="font-semibold">Where guests meet</h2>
      <p class="text-sm text-muted">Guests, drivers and family all get this one link. Change it here and every link already sent changes too.</p>
    </template>
    <UAlert v-if="error" color="error" variant="subtle" title="Could not load the gate" :description="error.statusMessage || error.message" />
    <div v-else-if="data" class="space-y-5">
      <div v-if="canEdit" class="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted p-4 text-sm">
        <p class="min-w-0 flex-1"><b>Not at the gate?</b> <template v-if="data.own">Make a link and open it on a phone there: the photo takes the pin with it.</template><template v-else>Send {{ data.page.business }} a link: they stand there and pin it on their phone.</template>
          <span v-if="data.asked" class="mt-1 block text-muted">Asked on {{ gateDay(data.asked.at.slice(0, 10)) }}{{ data.asked.used ? ', and pinned since' : '. Not pinned yet' }}. That link works until {{ gateDay(data.asked.until.slice(0, 10)) }}.</span>
        </p>
        <div class="flex flex-wrap gap-2">
          <UButton v-if="!data.own" color="neutral" variant="outline" label="Ask them to pin it" :loading="asking" :disabled="!data.canText" @click="ask(true)" />
          <UButton color="neutral" :variant="data.own ? 'outline' : 'ghost'" label="Make a link" :loading="asking" @click="ask(false)" />
        </div>
        <p v-if="!data.own && !data.canText" class="w-full text-muted">{{ data.page.business }} has no phone number here. Add it under Partners, or make a link and send it yourself.</p>
        <p v-if="link" class="flex w-full flex-wrap items-center gap-2"><b class="min-w-0 break-all">{{ link }}</b><UButton size="sm" color="neutral" variant="outline" label="Copy" @click="copy(link)" /></p>
      </div>
      <UAlert v-if="data.theirs" color="neutral" variant="subtle" :title="`${data.page.business} pinned this for everything they do`" description="Save a change here and it is for this product alone. Theirs stays as it is." />
      <div v-if="data.canUseTheirs && canEdit" class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-default p-4 text-sm">
        <p class="min-w-0 flex-1">This product has a gate of its own, so it doesn't follow {{ data.page.business }}'s.</p>
        <UButton color="neutral" variant="outline" label="Use theirs again" :loading="saving" @click="useTheirs" />
      </div>
      <p v-if="!data.page.gate && data.words" class="text-sm">Guests read now: <b>{{ data.words }}</b></p>

      <div class="grid gap-6">
        <fieldset :disabled="!canEdit" class="min-w-0 space-y-4">
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="The place everybody knows"><UInput v-model="landmark" :maxlength="GATE_LIMITS.landmark" placeholder="Total station" class="w-full" /></UFormField>
            <UFormField label="Its pin, if you have it" :error="markPin === 'bad' ? 'Two numbers, like 6.20291, 0.08901' : undefined"><UInput v-model="landmarkPin" placeholder="6.20291, 0.08901" class="w-full" /></UFormField>
            <UFormField label="What to look for, or do"><UInput v-model="look" :maxlength="GATE_LIMITS.look" placeholder="Blue gate. Hoot twice." class="w-full" /></UFormField>
            <UFormField label="The gate's pin" :error="gatePin === 'bad' ? 'Two numbers, like 6.20361, 0.08912' : undefined"><UInput v-model="pin" placeholder="6.20361, 0.08912" class="w-full" /></UFormField>
          </div>
          <GateWhere v-if="landmark.trim()" v-model="said" whose="the gate is:" :towns="data.towns" />
          <p v-if="data.page.gate?.checkedOn && gatePin === 'same'" class="flex items-center gap-2 text-sm font-medium text-success"><UIcon name="i-lucide-check" />Checked at the gate on {{ gateDay(data.page.gate.checkedOn) }}{{ data.checkedBy ? `, by ${by[data.checkedBy]}` : '' }}</p>
          <p v-else-if="gatePin && gatePin !== 'bad'" class="text-sm text-muted">A typed pin isn't shown as checked at the gate. One pinned by somebody standing there is, with the day.</p>
          <p v-if="problem" class="text-sm font-medium text-error" role="alert">{{ problem }}</p>
          <UButton v-if="canEdit" label="Save the gate" :loading="saving" @click="save" />
        </fieldset>
        <div class="max-w-md">
          <p class="mb-2 text-sm font-medium">What guests will see</p>
          <GateCard v-if="shown" :gate="shown">
            <template v-if="canEdit">
              <button type="button" @click="file?.click()">{{ shown.photo ? 'Change photo' : 'Add a photo' }}</button>
              <button v-if="shown.photo" type="button" @click="dropPhoto(); photoOff = true">Take it off</button>
            </template>
          </GateCard>
          <p v-else class="rounded-lg border border-dashed border-default p-4 text-sm text-muted">Give the gate's pin and where it is, and the way in is drawn here.</p>
          <input ref="file" type="file" accept="image/*" class="sr-only" tabindex="-1" aria-hidden="true" @change="pick">
          <p v-if="shown" class="sr-only">{{ gateWhere(shown) }}. {{ gateLook(shown) }}</p>
        </div>
      </div>
      <div v-if="data.page.gate" class="flex flex-wrap items-center gap-3 border-t border-default pt-4">
        <b class="min-w-0 flex-1 break-all text-sm">{{ publicUrl.replace(/^https?:\/\//, '') }}</b>
        <template v-if="data.page.open">
          <UButton color="neutral" variant="outline" label="Copy" @click="copy(publicUrl)" />
          <UButton color="neutral" variant="outline" label="Open it" :to="data.page.link" target="_blank" external />
        </template>
        <span v-else class="text-sm text-muted">Opens once this is on sale</span>
      </div>
    </div>
  </UCard>
</template>
