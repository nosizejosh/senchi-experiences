<script setup lang="ts">
/**
 * A ride on the guest's booking (#1123, D533, D534; canvas "Rides: the price,
 * and which car", 9 and 11): which car is coming and who drives it, or the one
 * question about a smaller car. The plate and the number come from the server
 * only in the two hours before. Guest page: no Nuxt UI.
 */
import type { GuestCar } from '../../shared/utils/rideCar'
import { VEHICLES, type VehicleKind } from '../../../catalogue/shared/utils/vehicles'

interface Ride { product: string, day: number, date: string, time: string, label: string, by: string, booked: VehicleKind, cars: GuestCar[], opensAt: string, km: number | null, amountPesewas: number | null, units: number | null, ask: { id: string, words: string, colour: string, kind: VehicleKind, seats: number, bigBags: number, people: number, backPesewas: number, until: string } | null }
const props = defineProps<{ ride: Ride, code: string, token: string }>()
const emit = defineEmits<{ changed: [] }>()
const weekday = (iso: string) => formatDate(new Date(`${iso.slice(0, 10)}T00:00:00Z`), { weekday: 'long', timeZone: 'UTC' })
const r = computed(() => props.ride)
const one = computed(() => VEHICLES[r.value.booked].one)
const driver = computed(() => r.value.cars[0]?.driver ?? 'Your driver')
const opens = computed(() => `${r.value.opensAt.slice(11, 16)} on ${weekday(r.value.opensAt)}`)
const id = useId()

const toast = useGuestToast()
const busy = ref(false)
const problem = ref<string | null>(null)
async function answer(yes: boolean) {
  busy.value = true
  problem.value = null
  const kept = `The ${one.value} you booked stays.`
  try {
    await $fetch(`/api/bookings/${props.code}/ride-car`, { method: 'POST', body: { token: props.token, id: r.value.ask!.id, yes } })
    // Said beside the page: the question goes once it is read again, and this card with it when no car is chosen yet
    toast.add({ title: yes ? 'Thank you. The smaller car is coming.' : kept, tone: 'info', duration: 8000 })
    emit('changed')
  }
  catch (e) {
    const said = e as { statusCode?: number, data?: { statusMessage?: string } }
    problem.value = said.data?.statusMessage ?? 'That didn\'t go through. Check your signal and try again.'
    // Closed meanwhile: the page shows how it stands now. With no signal it stays as it is, to try again
    if (said.statusCode === 404 || said.statusCode === 409) {
      toast.add({ title: problem.value, tone: 'warning', duration: 8000 })
      emit('changed')
    }
  }
  busy.value = false
}
</script>

<template>
  <section class="ride" :aria-labelledby="id">
    <template v-if="r.ask">
      <div class="in">
        <h2 :id="id">Is a smaller car all right on {{ weekday(r.date) }}?</h2>
        <p class="mt-1">{{ r.by }} would like to send this one instead of the {{ one }} you booked.</p>
      </div>
      <RideDrawing :kind="r.ask.kind" :colour="r.ask.colour" />
      <div class="in">
        <p class="big">{{ r.ask.words }}, {{ r.ask.seats }} seats</p>
        <p class="mt-1">{{ r.ask.people === 1 ? 'There is 1 of you' : `There are ${r.ask.people} of you` }}, so everyone has a seat. It takes {{ r.ask.bigBags === 1 ? '1 big bag' : `${r.ask.bigBags} big bags` }}.</p>
        <p v-if="r.ask.backPesewas" class="back"><span>You get back</span><b class="big">{{ formatCedis(r.ask.backPesewas) }}</b></p>
        <p v-if="r.ask.backPesewas" class="note">To how you paid. A person checks it first, once you say yes.</p>
        <p v-else class="note mt-2">The price stays as it is.</p>
        <button type="button" class="yes" :disabled="busy" @click="answer(true)">Yes, the smaller car is fine</button>
        <button type="button" class="no" :disabled="busy" @click="answer(false)">No, keep the {{ one }}</button>
        <p v-if="problem" class="mt-2 font-semibold" role="alert">{{ problem }}</p>
        <p class="note mt-3">If you don't answer by {{ r.ask.until.slice(11, 16) }} on {{ weekday(r.ask.until) }}, the {{ one }} stays.</p>
      </div>
    </template>
    <template v-else>
      <div class="in">
        <h2 :id="id">Your ride on {{ weekday(r.date) }}</h2>
        <p class="note mt-1">{{ r.label }}{{ r.time ? `, ${r.time}` : '' }}</p>
      </div>
      <div v-for="(c, i) in r.cars" :key="i">
        <RideDrawing :kind="c.kind" :colour="c.colour" />
        <div class="in">
          <p class="big">{{ c.words }}, {{ c.seats }} seats</p>
          <p v-if="c.driver" class="mt-1">{{ c.driver }} is driving, from {{ r.by }}.</p>
          <p v-if="c.plate" class="mt-3"><span class="plate">{{ c.plate }}</span></p>
          <a v-if="c.phone" :href="`tel:${c.phone}`" class="no">Call {{ c.driver ?? 'the driver' }}</a>
        </div>
      </div>
      <div class="in pt0">
        <p v-if="!r.cars.some(c => c.plate)" class="note">I'll show {{ r.cars.length > 1 ? 'the number plates and the drivers\' phone numbers' : `its number plate and ${driver}'s phone number` }} here from {{ opens }}, two hours before {{ r.cars.length > 1 ? 'they collect' : 'the car collects' }} you.</p>
        <p v-else class="note">If the plate doesn't match, don't get in. Call the driver or ask me.</p>
        <dl v-if="r.km || r.amountPesewas">
          <div v-if="r.km"><dt>By road</dt><dd>About {{ r.km }} km</dd></div>
          <div v-if="r.amountPesewas"><dt>{{ (r.units ?? 1) > 1 ? `All ${r.units} cars` : 'The whole car' }}</dt><dd>{{ formatCedis(r.amountPesewas) }}</dd></div>
        </dl>
      </div>
    </template>
  </section>
</template>

<style scoped>
.ride { overflow: hidden; border: 1px solid var(--theme-border, var(--ds-line)); border-radius: var(--ds-radius-l); background: var(--theme-surface, var(--ds-surface-raised)); color: var(--ds-ink); font-size: 0.9375rem; }
.in { padding: 1rem; }
.pt0 { padding-top: 0; }
h2 { font-size: 1.125rem; font-weight: 800; line-height: 1.3; }
.big { font-size: 1.0625rem; font-weight: 800; }
.note { font-size: 0.8125rem; color: var(--ds-ink-muted); }
.back { display: flex; justify-content: space-between; align-items: baseline; margin-top: 0.875rem; }
.plate { display: inline-block; padding: 0.25rem 0.75rem; border: 2px solid var(--ds-ink); border-radius: 0.5rem; background: #fff; color: #16191b; font-size: 1.375rem; font-weight: 800; letter-spacing: 0.02em; white-space: nowrap; }
.yes, .no { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 3.25rem; margin-top: 0.75rem; padding: 0 1rem; border-radius: 999px; font-size: 1rem; font-weight: 800; }
.yes { margin-top: 1.125rem; background: var(--theme-accent); color: var(--theme-accent-ink); }
.no { border: 1px solid var(--ds-line-strong); background: var(--ds-surface-raised); color: var(--ds-ink); }
.yes:focus-visible, .no:focus-visible { outline: 2px solid var(--ds-focus); outline-offset: 2px; }
.yes:disabled, .no:disabled { opacity: 0.6; }
dl { margin-top: 0.75rem; border-top: 1px solid var(--ds-line); }
dl div { display: flex; justify-content: space-between; gap: 1rem; padding-top: 0.625rem; }
dt { color: var(--ds-ink-muted); }
dd { font-weight: 700; }
</style>
