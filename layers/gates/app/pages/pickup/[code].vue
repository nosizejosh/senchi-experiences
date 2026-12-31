<script setup lang="ts">
/**
 * Where will the car find you? (#1307, D484): the guest pins their own gate
 * for a ride on their trip, from their booking's page and with its link.
 * Only whoever drives them is ever given it, and it goes when the trip is over.
 */
import { GATE_LIMITS, gateLook, gateWhere, type GateView } from '../../../shared/utils/gate'
import type { ReadyPin } from '../../components/GateSpot.vue'
import type { TakenPhoto } from '../../components/GatePhotoTake.vue'

interface Rides { rides: Array<{ line: string, label: string, onDate: string, endsAt: string, gate: GateView | null }>, sureMetres: number }
definePageMeta({ layout: 'guest', auth: false })
const route = useRoute()
const code = String(route.params.code ?? '').toUpperCase()
const token = typeof route.query.token === 'string' ? route.query.token : ''
const { data, error } = await useFetch<Rides>(`/api/bookings/${code}/gate`, { query: { token }, key: `pickup-${code}` })
if (error.value || !data.value) throw createError({ statusCode: 404, statusMessage: 'Booking not found', fatal: true })
useNoLine()
useSeoMeta({ title: 'Where will the car find you?', robots: 'noindex, nofollow' })
useHead({ titleTemplate: null, meta: [{ name: 'referrer', content: 'no-referrer' }] })

const line = ref(typeof route.query.line === 'string' ? route.query.line : '')
const ride = computed(() => data.value!.rides.find(r => r.line === line.value) ?? data.value!.rides[0] ?? null)
const changing = ref(false)
const pin = ref<ReadyPin | null>(null)
const photo = ref<TakenPhoto | null>(null)
const wantsPhoto = ref(false)
const spot = useTemplateRef<{ trying: boolean }>('spot')
const stays = ref(false)
const landmark = ref('')
const look = ref('')
const problem = ref('')
const busy = ref(false)
watch(ride, (r) => {
  landmark.value = r?.gate?.landmark ?? ''
  look.value = r?.gate?.look ?? ''
  pin.value = photo.value = null
  wantsPhoto.value = changing.value = stays.value = false
}, { immediate: true })
const day = (iso: string) => formatDate(new Date(`${iso.slice(0, 10)}T00:00:00Z`), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const back = `/booking/${code}?token=${encodeURIComponent(token)}`
const wrong = (e: unknown) => (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'It didn\'t go through. Keep this page open, and tap again when you have signal.'
async function save() {
  if (!ride.value || busy.value) return
  if (!pin.value && !stays.value && ride.value.gate && (photo.value || spot.value?.trying)) { problem.value = 'Wait for the pin, or say the gate hasn\'t moved.'; return }
  if (!pin.value && !ride.value.gate) { problem.value = 'Pin where you stand first.'; return }
  busy.value = true
  problem.value = ''
  const form = new FormData()
  const { lat, lng, within, there } = pin.value ?? {}
  form.set('about', JSON.stringify({ landmark: landmark.value, look: look.value, pin: pin.value ? { lat, lng, within } : null, there: !!there, ...(photo.value ? { spot: photo.value.spot } : {}) }))
  if (photo.value) form.set('photo', photo.value.blob, 'gate.jpg')
  try {
    data.value = await $fetch<Rides>(`/api/bookings/${code}/gate`, { method: 'POST', query: { token, line: ride.value.line }, body: form })
    changing.value = false
  }
  catch (e) { problem.value = wrong(e) }
  busy.value = false
}
async function remove() {
  if (!ride.value || !window.confirm('Take your gate off? Your driver won\'t be able to open it.')) return
  try { data.value = await $fetch<Rides>(`/api/bookings/${code}/gate`, { method: 'DELETE', query: { token, line: ride.value.line } }) }
  catch (e) { problem.value = wrong(e) }
}
</script>

<template>
  <div class="mx-auto max-w-[30rem] px-4 pt-5">
    <template v-if="ride">
      <h1 class="text-[2.125rem] font-extrabold leading-[1.09] tracking-[-0.03em]">Where will the car find you?</h1>
      <label v-if="data!.rides.length > 1" class="mt-3 block text-sm font-bold">Which ride<select v-model="line" class="field"><option v-for="r in data!.rides" :key="r.line" :value="r.line">{{ r.label }}, {{ day(r.onDate) }}</option></select></label>
      <p v-else class="mt-1 text-sm text-ds-ink-muted">{{ ride.label }}, {{ day(ride.onDate) }}</p>

      <template v-if="ride.gate && !changing">
        <div class="saved" role="status">
          <div v-if="ride.gate.photo" class="shot"><GatePicture :gate="ride.gate" /></div>
          <p class="font-bold">{{ ride.gate.landmark ? gateWhere(ride.gate) : 'Your gate is pinned' }}</p>
          <p v-if="ride.gate.look" class="text-sm">{{ gateLook(ride.gate) }}</p>
        </div>
        <button type="button" class="quiet mt-3" @click="changing = true">Change it</button>
        <button type="button" class="link" @click="remove">Take it off</button>
      </template>
      <form v-else novalidate @submit.prevent="save">
        <p class="mt-2 text-ds-ink-muted">Pin your gate once. Your driver gets it on the day.</p>
        <GateSpot ref="spot" v-model="pin" class="mt-4" :sure="data!.sureMetres" :far="100000" :had="!!ride.gate" @stays="stays = true" />
        <label for="ride-landmark" class="mt-4 block text-[0.9375rem] font-bold">What is it next to?<input id="ride-landmark" v-model="landmark" type="text" autocomplete="off" :maxlength="GATE_LIMITS.landmark" placeholder="The pharmacy" class="field"></label>
        <label for="ride-look" class="mt-4 block text-[0.9375rem] font-bold">What should the driver look for, or do?<input id="ride-look" v-model="look" type="text" autocomplete="off" :maxlength="GATE_LIMITS.look" placeholder="Black gate. Ring the bell." class="field"></label>
        <GatePhotoTake v-if="wantsPhoto || photo || ride.gate?.photo" v-model="photo" class="mt-4" :had="ride.gate?.photo ? { src: ride.gate.photo.small, spot: ride.gate.photo.spot } : null" />
        <button v-else type="button" class="quiet mt-4" @click="wantsPhoto = true"><GateIcon name="camera" />Add a photo, if you like</button>
        <p v-if="problem" class="mt-3 text-sm font-semibold text-ds-danger" role="alert">{{ problem }}</p>
        <button type="submit" class="main mt-4" :disabled="busy">{{ busy ? 'Saving…' : 'Save my gate' }}</button>
      </form>
      <div class="only"><GateIcon name="lock" /><p><b>It goes to whoever drives you, and nobody else.</b> It isn't on any page, and the link stops working on {{ day(ride.endsAt) }}, the day after your trip. Then it is deleted.</p></div>
    </template>
    <template v-else>
      <h1 class="text-[1.75rem] font-extrabold leading-tight tracking-[-0.025em]">No car to pin a gate for</h1>
      <p class="mt-2">There is no ride still to come on this trip.</p>
    </template>
    <NuxtLink :to="back" class="link">Back to my trip</NuxtLink>
  </div>
</template>

<style scoped>
.field { display: block; width: 100%; min-height: 3.25rem; margin-top: 0.375rem; padding: 0.625rem 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: 0.75rem; background: var(--ds-surface-raised); font-size: 1rem; font-weight: 500; }
.main, .quiet { display: flex; align-items: center; justify-content: center; gap: 0.5rem; width: 100%; min-height: 3.25rem; border: 1px solid var(--ds-line-strong); border-radius: 0.75rem; background: var(--ds-surface-raised); font-weight: 700; }
.main { border-color: var(--ds-primary); background: var(--ds-primary); color: var(--ds-on-primary); }
.main:disabled { opacity: 0.65; }
.saved { margin-top: 1rem; padding: 1rem; border: 1px solid var(--ds-line); border-radius: var(--ds-radius-l); }
.shot { aspect-ratio: 4 / 3; margin-bottom: 0.75rem; overflow: hidden; border-radius: 0.75rem; }
.only { display: flex; gap: 0.75rem; margin-top: 1.125rem; padding: 0.875rem 1rem; border-radius: var(--ds-radius-l); background: var(--ds-calm); font-size: 0.875rem; line-height: 1.45; }
.only svg { flex: none; }
.link { display: inline-flex; align-items: center; min-height: 2.75rem; margin-right: 1rem; font-size: 0.9375rem; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }
.field:focus-visible, button:focus-visible, .link:focus-visible { outline: 3px solid var(--ds-focus); outline-offset: 2px; }
</style>
