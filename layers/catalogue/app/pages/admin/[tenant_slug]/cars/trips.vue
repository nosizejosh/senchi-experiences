<script setup lang="ts">
/**
 * What a trip costs (#1121, D531), for all of an owner's cars: where they
 * start, how far they go, the empty kilometres, and fixed prices; with a trip
 * to try, worked out as a guest's is. Josh's boards, 1 January 2027.
 * docs/manual/97-your-cars.md
 */
import { fetchProblem } from '../../../../../../booking/shared/utils/staff'
import { carPriceWords, typedPesewas, typeOf, type CarNeeds, type CountryAreas, type VehicleType } from '../../../../../shared/utils/fleet'
import { fuelEstimate, noRideWords, ridePrice, rideTermsProblem, sameRideTerms, type EmptyShare, type RideCar, type RidePlace, type RideRoads, type RideTerms, type RoutePrice } from '../../../../../shared/utils/ridePrice'
import type { RideRules } from '../../../../../shared/utils/ridePriceRules'

interface View { canEdit: boolean, ownYes: boolean, types: VehicleType[], areas: CountryAreas, needs: CarNeeds, dayFuel: string, rules: RideRules, towns: RidePlace[], terms: RideTerms | null, asked: RideTerms | null, askedNote: string | null, seenAt: string | null, cars: RideCar[], routeCars: { type: string, seats: number }[], history: { id: string, at: string, by: string, reason: string, changes: string[] }[] }
const toast = useToast()
const slug = computed(() => String(useRoute().params.tenant_slug))
useHead({ title: 'What a trip costs' })
const { data, error, refresh } = await useFetch<View>('/api/org/ride-terms', { query: computed(() => ({ slug: slug.value })) })
const editable = computed(() => !!data.value?.canEdit)
const towns = computed(() => data.value?.towns ?? [])
const town = (id: string) => towns.value.find(t => t.id === id)
const townItems = computed(() => towns.value.map(t => ({ value: t.id, label: t.name, description: t.region ?? undefined })))
const sort = (c: { type: string, seats: number }) => `${typeOf(data.value?.types ?? [], c.type).name}, ${c.seats} ${c.seats === 1 ? 'seat' : 'seats'}`

// ---- What is typed
interface Route { fromId: string, toId: string, bothWays: boolean, prices: RoutePrice[] }
const form = reactive({ baseId: '', reachKm: 200, comePercent: 0 as EmptyShare, homePercent: 50 as EmptyShare, routes: [] as Route[] })
const typedNow = () => JSON.stringify(form)
let filled = ''
function fill() {
  // What was asked for, while it waits: saving again never takes it back by accident
  const t = data.value?.asked ?? data.value?.terms
  if (t) Object.assign(form, { baseId: t.base.id, reachKm: t.reachKm, comePercent: t.comePercent, homePercent: t.homePercent, routes: t.routes.map(r => ({ fromId: r.from.id, toId: r.to.id, bothWays: r.bothWays, prices: r.prices.map(p => ({ ...p })) })) })
  filled = typedNow()
}
fill()
watch(data, () => { if (filled === typedNow()) fill() })
const draft = computed<RideTerms | null>(() => {
  const base = town(form.baseId)
  return base ? { base, reachKm: Number(form.reachKm), comePercent: form.comePercent, homePercent: form.homePercent, routes: form.routes.flatMap((r) => { const [from, to] = [town(r.fromId), town(r.toId)]; return from && to ? [{ from, to, bothWays: r.bothWays, prices: r.prices }] : [] }) } : null
})
/** The first time there is one question; the rest opens once it is answered */
const begun = ref(!!form.baseId)
const SHARES: { value: EmptyShare, label: string }[] = [{ value: 0, label: 'Nothing' }, { value: 50, label: 'Half' }, { value: 100, label: 'All of it' }]

// ---- A trip to try
const trial = reactive({ fromId: 'kotoka-airport', toId: 'akosombo', car: 0, waits: false, hours: 3 })
const cars = computed(() => data.value?.cars ?? [])
const carItems = computed(() => cars.value.map((c, i) => ({ value: i, label: `${sort(c)}: ${carPriceWords(c.price)}` })))
const measured = ref<{ key: string, roads: RideRoads } | null>(null)
const measureFailed = ref('')
const key = computed(() => form.baseId && trial.fromId && trial.toId && trial.fromId !== trial.toId ? `${form.baseId} ${trial.fromId} ${trial.toId}` : '')
watch(key, async (k) => {
  if (!k || !cars.value.length) return
  measureFailed.value = ''
  try {
    const r = await $fetch<{ roads: RideRoads }>('/api/org/ride-terms/roads', { method: 'POST', query: { slug: slug.value }, body: { baseId: form.baseId, fromId: trial.fromId, toId: trial.toId } })
    if (key.value === k) measured.value = { key: k, roads: r.roads }
  }
  catch (e) { measureFailed.value = fetchProblem(e).message }
}, { immediate: import.meta.client })
onMounted(() => { if (key.value && !measured.value) triggerRef(measured) })
const tried = computed(() => {
  const [car, from, to, terms, d] = [cars.value[trial.car], town(trial.fromId), town(trial.toId), draft.value, data.value]
  if (!car || !from || !to || !terms || !d) return null
  if (from.id === to.id) return { car, from, to, terms, answer: { ok: false as const, why: 'same_place' as const } }
  if (measured.value?.key !== key.value) return null
  const at = (p: RidePlace) => ({ ...p, town: p.name })
  const answer = ridePrice(car, { from: at(from), to: at(to), roads: measured.value.roads, waitHours: trial.waits ? trial.hours : null }, terms, { rules: d.rules, needs: d.needs, areas: d.areas, middle: car.price.mode === 'day' ? towns.value.find(t => t.name === (car.price as { area: string }).area) ?? null : null })
  return { car, from, to, terms, answer, fuel: fuelEstimate(car.price, typeOf(d.types, car.type).kind, measured.value.roads.trip, d.dayFuel, d.rules) }
})
const under = computed(() => {
  const t = tried.value
  if (!t?.answer.ok) return ''
  const s = t.answer.sum
  if (s.how === 'route') return `Your fixed price for this route. By the kilometre it's ${formatCedis(s.byKmPesewas ?? 0)}.`
  if (s.how === 'day') return t.fuel != null ? `A day's hire. The guest buys the fuel: we tell them about ${formatCedis(t.fuel)}.` : 'A day\'s hire, with fuel in it.'
  if (trial.waits && t.terms.routes.length) return 'There and back goes by the kilometre: a fixed price is for one way.'
  return s.least ? 'Your least for a trip in this car.' : 'Kilometres are our own estimate by road.'
})

// ---- One route
const editing = ref<number | null>(null)
const routeOpen = computed({ get: () => editing.value !== null, set: (v) => { if (!v) editing.value = null } })
const one = reactive({ fromId: '', toId: '', bothWays: true, cedis: [] as string[] })
const routeProblem = ref('')
/** The sorts of car to price: the owner's now, and any this route already has */
const routeSorts = computed(() => {
  const now = data.value?.routeCars ?? []
  const had = editing.value != null && editing.value >= 0 ? form.routes[editing.value]?.prices ?? [] : []
  return [...now, ...had.filter(h => !now.some(c => c.type === h.type && c.seats === h.seats)).map(h => ({ type: h.type, seats: h.seats }))]
})
function editRoute(i: number) {
  editing.value = i
  routeProblem.value = ''
  const r = form.routes[i]
  Object.assign(one, { fromId: r?.fromId ?? '', toId: r?.toId ?? '', bothWays: r?.bothWays ?? true, cedis: routeSorts.value.map((c) => { const p = r?.prices.find(x => x.type === c.type && x.seats === c.seats); return p ? String(p.pesewas / 100) : '' }) })
}
function keepRoute() {
  const prices = routeSorts.value.flatMap((c, i) => { const p = typedPesewas(one.cedis[i] ?? ''); return p == null ? [] : [{ ...c, pesewas: p }] })
  const [from, to] = [town(one.fromId), town(one.toId)]
  routeProblem.value = !from || !to ? 'Choose both places.' : ''
  if (routeProblem.value) return
  const next = { fromId: one.fromId, toId: one.toId, bothWays: one.bothWays, prices }
  const routes = editing.value === -1 ? [...form.routes, next] : form.routes.map((r, i) => i === editing.value ? next : r)
  const whole = { ...draft.value!, routes: routes.map(r => ({ from: town(r.fromId)!, to: town(r.toId)!, bothWays: r.bothWays, prices: r.prices })) }
  routeProblem.value = rideTermsProblem({ ...whole, reachKm: 1 }, data.value!.rules) ?? ''
  if (routeProblem.value) return
  form.routes = routes
  editing.value = null
}
function dropRoute() {
  form.routes = form.routes.filter((_, i) => i !== editing.value)
  editing.value = null
}
const priceFor = (r: Route, c: { type: string, seats: number }) => r.prices.find(p => p.type === c.type && p.seats === c.seats)?.pesewas ?? null

// ---- Saving
const reason = ref('')
const failed = ref('')
const busy = ref(false)
const changed = computed(() => !!draft.value && !sameRideTerms(draft.value, data.value?.asked ?? data.value?.terms ?? null))
/** A host's own, once guests pay by it: two-step sign-in and a reason (D326) */
const asksWhy = computed(() => !!data.value?.ownYes && !!data.value.terms && changed.value)
async function save() {
  failed.value = draft.value ? rideTermsProblem(draft.value, data.value!.rules) ?? '' : 'Say where your cars start from.'
  if (failed.value) return
  busy.value = true
  try {
    const { waits } = await $fetch<{ waits: boolean }>('/api/org/ride-terms', { method: 'PUT', query: { slug: slug.value }, body: { baseId: form.baseId, reachKm: Number(form.reachKm), comePercent: form.comePercent, homePercent: form.homePercent, routes: form.routes, seenAt: data.value!.seenAt, ...(reason.value.trim() ? { reason: reason.value.trim() } : {}) } })
    toast.add({ title: waits ? 'Sent to 82Brands for a yes' : 'Saved', description: waits && data.value?.terms ? 'Trips cost what they did until then.' : undefined, color: 'success' })
    reason.value = ''
    filled = typedNow()
    await refresh()
  }
  catch (e) { failed.value = fetchProblem(e).message }
  finally { busy.value = false }
}
</script>

<template>
  <UDashboardPanel id="ride-prices">
    <template #header>
      <UDashboardNavbar title="What a trip costs">
        <template #leading>
          <UButton :to="`/admin/${slug}/cars`" icon="i-lucide-chevron-left" color="neutral" variant="ghost" aria-label="Back to your cars" />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <UAlert v-if="error" :color="error.statusCode === 404 ? 'neutral' : 'error'" variant="subtle" :title="error.statusCode === 404 ? 'No cars here' : 'Could not load what your trips cost'" :description="error.statusCode === 404 ? 'Only a host or a partner keeps a list of cars.' : 'Reload the page to try again.'" />
      <div v-else-if="data" class="flex flex-col gap-6 pb-10">
        <UAlert v-if="data.asked" color="warning" variant="subtle" title="Waiting for 82Brands" :description="data.terms ? 'What you see here is what you asked for. Trips cost what they did until we say yes.' : 'Trips have no price until we say yes.'" />
        <UAlert v-if="data.askedNote" color="error" variant="subtle" title="82Brands couldn't take your last change" :description="data.askedNote" />

        <div v-if="!begun && editable" class="flex w-full max-w-xl flex-col gap-4">
          <div>
            <h1 class="text-xl font-semibold text-highlighted">
              Where do your cars start from?
            </h1>
            <p class="mt-1 text-muted">
              A trip's price begins at your base. Until we know it, guests can't book a trip with you.
            </p>
          </div>
          <UFormField label="Town or area" help="Guests see the town, never your address.">
            <USelectMenu v-model="form.baseId" value-key="value" :items="townItems" placeholder="Choose a town" size="lg" class="w-full" />
          </UFormField>
          <UButton label="Next: how far you go" size="lg" block :disabled="!form.baseId" @click="begun = true" />
        </div>
        <p v-else-if="!begun" class="text-muted">
          Your owners and admins can say what a trip costs.
        </p>

        <div v-else class="grid w-full max-w-xl gap-8 lg:max-w-none lg:grid-cols-[minmax(0,1fr)_25rem]">
          <form class="flex min-w-0 flex-col gap-8" novalidate @submit.prevent="save">
            <fieldset :disabled="!editable" class="flex min-w-0 max-w-xl flex-col gap-5">
              <UFormField label="Your cars start from">
                <USelectMenu v-model="form.baseId" value-key="value" :items="townItems" :disabled="!editable" size="lg" class="w-full" />
              </UFormField>
              <UFormField label="They go up to, in km" :help="`By road from ${town(form.baseId)?.name ?? 'there'}, to the pick-up and to where the trip ends.`">
                <UInputNumber v-model="form.reachKm" :min="1" :max="data.rules.mostReachKm" :step="10" :step-snapping="false" size="lg" class="w-full" />
              </UFormField>
              <div class="flex flex-col gap-4">
                <div>
                  <h2 class="font-semibold text-highlighted">
                    When the car is empty, the guest pays
                  </h2>
                  <p class="text-sm text-muted">
                    A share of the car's own price a kilometre.
                  </p>
                </div>
                <URadioGroup v-model="form.comePercent" legend="On the way to them" :items="SHARES" :disabled="!editable" orientation="horizontal" variant="table" size="lg" :ui="{ fieldset: 'w-full', item: 'flex-1' }" />
                <URadioGroup v-model="form.homePercent" legend="On the way home" :items="SHARES" :disabled="!editable" orientation="horizontal" variant="table" size="lg" :ui="{ fieldset: 'w-full', item: 'flex-1' }" />
                <p class="text-sm text-muted">
                  A car priced by the day costs a day's hire for a trip. How far you go counts for it too; the empty kilometres and fixed prices don't.
                </p>
              </div>
            </fieldset>

            <section class="flex flex-col gap-3" aria-labelledby="fixed">
              <div class="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 id="fixed" class="font-semibold text-highlighted">
                    Fixed prices
                  </h2>
                  <p class="text-sm text-muted">
                    For one way, empty kilometres included. These win. There and back goes by the kilometre.
                  </p>
                </div>
                <UButton v-if="editable && data.routeCars.length" icon="i-lucide-plus" label="Add a route" color="neutral" variant="outline" @click="editRoute(-1)" />
              </div>
              <p v-if="!data.routeCars.length" class="text-sm text-muted">
                You can fix a price once you have a car priced by distance or on a meter.
              </p>
              <ul v-if="form.routes.length" class="flex flex-col gap-3 lg:hidden">
                <li v-for="(r, i) in form.routes" :key="i" class="rounded-xl border border-default bg-default p-4">
                  <div class="flex items-start justify-between gap-3">
                    <div>
                      <h3 class="font-semibold text-highlighted">
                        {{ town(r.fromId)?.name }} to {{ town(r.toId)?.name }}
                      </h3>
                      <p class="text-sm text-muted">
                        {{ r.bothWays ? 'Both ways' : 'This way only' }}
                      </p>
                    </div>
                    <UButton v-if="editable" label="Change" color="neutral" variant="link" :aria-label="`Change ${town(r.fromId)?.name} to ${town(r.toId)?.name}`" @click="editRoute(i)" />
                  </div>
                  <dl class="mt-2 text-sm">
                    <div v-for="c in data.routeCars" :key="sort(c)" class="flex justify-between gap-3 py-0.5">
                      <dt>{{ sort(c) }}</dt>
                      <dd :class="priceFor(r, c) != null ? 'font-semibold' : 'text-muted'">
                        {{ priceFor(r, c) != null ? formatCedis(priceFor(r, c)!) : 'By the kilometre' }}
                      </dd>
                    </div>
                  </dl>
                </li>
              </ul>
              <div v-if="form.routes.length" class="hidden overflow-x-auto lg:block" tabindex="0" role="region" aria-label="Fixed prices">
                <table class="w-full border-separate border-spacing-0 overflow-hidden rounded-lg border border-accented text-sm">
                  <thead>
                    <tr class="bg-elevated text-left">
                      <th scope="col" class="p-3 font-semibold">
                        Route
                      </th>
                      <th scope="col" class="p-3 font-semibold">
                        Counts
                      </th>
                      <th v-for="c in data.routeCars" :key="sort(c)" scope="col" class="p-3 text-right font-semibold">
                        {{ sort(c) }}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(r, i) in form.routes" :key="i" class="[&>*]:border-t [&>*]:border-default">
                      <th scope="row" class="p-3 text-left font-semibold text-highlighted">
                        <button v-if="editable" type="button" class="text-left underline underline-offset-4" @click="editRoute(i)">
                          {{ town(r.fromId)?.name }} to {{ town(r.toId)?.name }}
                        </button>
                        <template v-else>
                          {{ town(r.fromId)?.name }} to {{ town(r.toId)?.name }}
                        </template>
                      </th>
                      <td class="p-3">
                        {{ r.bothWays ? 'Both ways' : 'This way' }}
                      </td>
                      <td v-for="c in data.routeCars" :key="sort(c)" class="p-3 text-right tabular-nums" :class="priceFor(r, c) != null ? 'font-semibold' : 'text-muted'">
                        {{ priceFor(r, c) != null ? formatCedis(priceFor(r, c)!) : 'By the km' }}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <div v-if="editable" class="flex max-w-xl flex-col gap-3">
              <UFormField v-if="asksWhy" label="Why does it change?" help="Guests pay by these, so a change asks for two-step sign-in and a reason." required>
                <UInput v-model="reason" :maxlength="300" autocomplete="off" size="lg" class="w-full" />
              </UFormField>
              <p v-if="failed" class="text-sm text-error" role="alert">
                {{ failed }}
              </p>
              <UButton type="submit" :label="data.ownYes ? 'Save' : 'Save, and ask 82Brands'" size="lg" block :loading="busy" :disabled="!changed" />
            </div>
          </form>

          <section class="flex h-fit min-w-0 flex-col gap-4 rounded-xl border border-default bg-default p-4 sm:p-5 lg:sticky lg:top-4" aria-labelledby="try">
            <h2 id="try" class="font-semibold text-highlighted">
              Try a trip
            </h2>
            <p v-if="!cars.length" class="text-sm text-muted">
              Add a car and its price first. <NuxtLink :to="`/admin/${slug}/cars`" class="font-semibold underline">Your cars</NuxtLink>
            </p>
            <template v-else>
              <div class="grid grid-cols-2 gap-3">
                <UFormField label="From">
                  <USelectMenu v-model="trial.fromId" value-key="value" :items="townItems" size="lg" class="w-full" />
                </UFormField>
                <UFormField label="To">
                  <USelectMenu v-model="trial.toId" value-key="value" :items="townItems" size="lg" class="w-full" />
                </UFormField>
              </div>
              <UFormField label="In">
                <USelect v-model="trial.car" :items="carItems" size="lg" class="w-full" />
              </UFormField>
              <USwitch v-model="trial.waits" label="It waits, and brings them back" />
              <UFormField v-if="trial.waits" label="Hours it waits">
                <UInputNumber v-model="trial.hours" :min="1" :max="data.rules.mostWaitHours" size="lg" class="w-40" />
              </UFormField>
              <div aria-live="polite" class="flex flex-col gap-4">
                <template v-if="tried">
                  <p v-if="!tried.answer.ok" class="flex gap-2 text-sm font-medium text-error">
                    <UIcon name="i-lucide-triangle-alert" class="mt-0.5 size-4 shrink-0" />{{ noRideWords(tried.answer, { from: tried.from.name, to: tried.to.name, base: tried.terms.base.name, reachKm: tried.terms.reachKm }) }}
                  </p>
                  <template v-else>
                    <RidePriceDrive v-if="tried.answer.sum.legs.length" :sum="tried.answer.sum" :terms="tried.terms" :price="tried.car.price" :from="tried.from.name" :to="tried.to.name" />
                    <div class="border-t border-accented pt-3">
                      <p class="flex items-baseline justify-between gap-3">
                        <span class="font-semibold">You'd be paid</span><b class="text-2xl text-highlighted">{{ formatCedis(tried.answer.sum.pesewas) }}</b>
                      </p>
                      <p class="mt-1 text-sm text-muted">
                        {{ under }}
                      </p>
                    </div>
                  </template>
                </template>
                <p v-else-if="measureFailed" class="text-sm text-error">
                  {{ measureFailed }}
                </p>
              </div>
            </template>
          </section>
        </div>

        <section v-if="data.history.length" class="flex max-w-xl flex-col gap-2" aria-labelledby="history">
          <h2 id="history" class="font-semibold text-highlighted">
            How it has changed
          </h2>
          <ul class="flex flex-col gap-2 text-sm">
            <li v-for="h in data.history" :key="h.id">
              <b>{{ fleetDay(h.at.slice(0, 10)) }}, {{ h.by }}</b>: {{ h.changes.join('. ') || 'First prices' }}<span v-if="h.changes.length" class="text-muted">. {{ h.reason }}</span>
            </li>
          </ul>
        </section>
      </div>

      <UModal v-model:open="routeOpen" title="A fixed price" :description="`For one way. It counts for a pick-up and an end within ${data?.rules.routeKm} km of these places.`">
        <template #body>
          <form id="route" class="flex flex-col gap-4" novalidate @submit.prevent="keepRoute">
            <UFormField label="From">
              <USelectMenu v-model="one.fromId" value-key="value" :items="townItems" placeholder="Choose a town" size="lg" class="w-full" />
            </UFormField>
            <UFormField label="To">
              <USelectMenu v-model="one.toId" value-key="value" :items="townItems" placeholder="Choose a town" size="lg" class="w-full" />
            </UFormField>
            <USwitch v-model="one.bothWays" label="The same price both ways" />
            <UFormField v-for="(c, i) in routeSorts" :key="sort(c)" :label="sort(c)">
              <UInput v-model="one.cedis[i]" inputmode="decimal" autocomplete="off" size="lg" class="w-full" :ui="{ base: 'ps-13' }"><template #leading><span class="text-sm text-muted">GH₵</span></template></UInput>
            </UFormField>
            <p class="text-sm text-muted">
              Leave one empty to price it by the kilometre.
            </p>
            <p v-if="routeProblem" class="text-sm text-error" role="alert">
              {{ routeProblem }}
            </p>
          </form>
        </template>
        <template #footer>
          <div class="flex w-full flex-wrap justify-between gap-2">
            <UButton v-if="editing !== -1" label="Take this route off" color="neutral" variant="ghost" @click="dropRoute" />
            <UButton type="submit" form="route" label="Keep this route" class="ms-auto" />
          </div>
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
