<script setup lang="ts">
/**
 * My flights on a shared plan (#644, D300): the one in and the one home,
 * with the same card as the planner's airport stops. Only I and the
 * organisers see them; the organisers' planner starts its cars from them.
 * Organisers see everyone's here. Loaded only when tapped.
 */
import type { Arrival } from '../../../catalogue/shared/utils/pickup'
import { groupError, useGroupApi, type GroupView } from '../composables/useGroup'

const props = defineProps<{ view: GroupView, code: string }>()
const emit = defineEmits<{ changed: [], close: [] }>()

const api = useGroupApi(props.code)
const dlg = ref<HTMLDialogElement | null>(null)
const busy = ref(false)
const error = ref<string | null>(null)
const said = ref<string | null>(null)
onMounted(() => dlg.value?.showModal())

type Way = 'in' | 'out'
const flights = computed(() => props.view.flights!)
const dateOf = (day: number) => new Date(Date.parse(`${props.view.date}T00:00:00Z`) + day * 86_400_000).toISOString().slice(0, 10)
const short = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const nights = computed(() => props.view.nights ?? 0)
const daysFor = (way: Way) => {
  const last = nights.value + (way === 'out' ? 1 : 0)
  return last ? Array.from({ length: last + 1 }, (_, d) => ({ day: d, label: short(dateOf(d)) })) : null
}
/** What the card starts with: my flight as given, else one for me alone with a big bag */
const fresh = (way: Way): Arrival => ({ ...(way === 'out' ? { ...firstDeparture(1), day: nights.value } : firstArrival(1)) })
const start = (way: Way): Arrival => {
  const f = flights.value.mine[way]
  return f ? { flight: f.flight, at: f.at, day: f.day ?? (way === 'out' ? nights.value : 0), people: f.people, childSeats: f.childSeats, bags: f.bags, ...(way === 'out' ? { out: true as const } : {}) } : fresh(way)
}
const drafts = ref<Record<Way, Arrival>>({ in: start('in'), out: start('out') })
const open = ref<Way | null>(null)
const ways = computed(() => (['in', 'out'] as const).filter(w => flights.value.ways[w] || flights.value.mine[w]))
const WORDS = { in: { title: 'Your flight in', at: 'Landing at Kotoka', add: 'Add my flight in' }, out: { title: 'Your flight home', at: 'Leaving from Kotoka', add: 'Add my flight home' } } as const
const line = (f: NonNullable<GroupView['flights']>['mine']['in']) => f ? `${short(f.date)}: ${arrivalWords(f)}` : ''

async function save(way: Way, flight: Arrival | null) {
  busy.value = true
  error.value = null
  said.value = null
  try {
    await api.act({ do: 'flight', way, flight: flight && { flight: flight.flight, at: flight.at, date: dateOf(flight.day ?? 0), people: flight.people, childSeats: flight.childSeats, bags: flight.bags } })
    if (!flight) drafts.value[way] = fresh(way)
    open.value = null
    said.value = flight ? 'Saved. The organisers can see it.' : 'Taken off.'
    emit('changed')
  }
  catch (e) {
    error.value = groupError(e)
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <dialog ref="dlg" class="g-sheet" aria-labelledby="g-flights-h" @close="emit('close')" @click.self="dlg?.close()">
    <div class="p-5">
      <h2 id="g-flights-h" class="font-heading text-xl font-extrabold">Flights</h2>
      <p class="mt-1 text-sm text-ds-ink-muted">Only you and the organisers see your flight. They book the cars to and from Kotoka from what everyone gives.</p>
      <p role="status" class="text-sm font-semibold">{{ said }}</p>
      <p v-if="error" class="mt-2 text-sm font-semibold text-ds-danger" role="alert">{{ error }}</p>

      <section v-for="w in ways" :key="w" class="mt-4" :aria-label="WORDS[w].title">
        <template v-if="open === w">
          <PickupArrival :arrival="drafts[w]" :index="0" :label="WORDS[w].at" :partner-name="null" :max-people="view.guests" :child-seats-max="null" :amount-pesewas="null" :note="null" :pricing="false" :max-bags="flights.maxBags" :days="daysFor(w)" :their-time="null" own @change="a => drafts[w] = a" />
          <div class="mt-3 flex flex-wrap gap-2">
            <button type="button" class="g-chip is-main" :disabled="busy || !!arrivalMissing(drafts[w])" @click="save(w, drafts[w])">Save my flight</button>
            <button type="button" class="g-chip" @click="open = null">Cancel</button>
          </div>
        </template>
        <template v-else-if="flights.mine[w]">
          <p class="text-sm font-bold">{{ WORDS[w].title }}</p>
          <p class="text-sm">{{ line(flights.mine[w]) }}</p>
          <p v-if="flights.mine[w]!.day == null" class="mt-1 text-sm font-semibold">The trip's dates have moved. Change this flight, or take it off.</p>
          <div class="mt-2 flex flex-wrap gap-2">
            <button type="button" class="g-chip" @click="drafts[w] = start(w); open = w">Change it</button>
            <button type="button" class="g-chip" :disabled="busy" @click="save(w, null)">Take it off</button>
          </div>
        </template>
        <button v-else type="button" class="g-chip" @click="open = w">{{ WORDS[w].add }}</button>
      </section>

      <section v-if="flights.all" class="mt-5" aria-labelledby="g-flights-all">
        <h3 id="g-flights-all" class="text-sm font-extrabold">Everyone's, for the organisers</h3>
        <p v-if="!flights.all.length" class="mt-1 text-sm text-ds-ink-muted">Nobody has added a flight yet.</p>
        <ul v-else class="mt-1 space-y-2">
          <li v-for="f in flights.all" :key="f.memberId" class="g-flight">
            <p class="font-semibold">{{ f.firstName }}</p>
            <template v-for="w in (['in', 'out'] as const)" :key="w">
              <p v-if="f[w]" class="text-sm">{{ line(f[w]) }}<b v-if="f[w]!.day == null"> · not on the trip's dates</b></p>
            </template>
          </li>
        </ul>
        <p v-if="flights.all.length" class="mt-2 text-sm text-ds-ink-muted">Tap <b>Change or book</b>: the airport pick-up and drop-off start with these.</p>
      </section>
      <button type="button" class="g-chip mt-5 w-full" @click="dlg?.close()">Done</button>
    </div>
  </dialog>
</template>

<style scoped>
.g-sheet { width: 100%; max-width: 26rem; max-height: 92vh; margin: auto auto 0; padding: 0; border: 0; border-radius: 24px 24px 0 0; background: #fff; color: var(--ds-ink); }
@media (min-width: 640px) { .g-sheet { margin: auto; border-radius: 24px; } }
.g-sheet::backdrop { background: rgb(34 34 34 / 0.4); }
.g-chip { min-height: 44px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-size: 0.875rem; font-weight: 700; color: var(--ds-ink); }
.g-chip.is-main { border-color: var(--theme-accent); background: var(--theme-accent); color: var(--theme-accent-ink); }
.g-chip:disabled { opacity: 0.6; }
.g-flight { padding: 0.625rem 0.75rem; border: 1px solid var(--ds-line); border-radius: 14px; }
.g-chip:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
