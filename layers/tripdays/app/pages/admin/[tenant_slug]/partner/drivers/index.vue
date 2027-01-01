<script setup lang="ts">
/** Drivers (#1112, R27; #1123, canvas "Rides: the price, and which car", 7): a business's own pick-ups from today on, which car goes for each and who drives it. The guest is sent it by the site two hours before; a guest's name and number stay with 82Brands. docs/manual/23-partners.md */
import { unitsText } from '../../../../../../../booking/shared/utils/partnerPortal'
import { fetchProblem } from '../../../../../../../booking/shared/utils/staff'
import { ruleClockWords } from '../../../../../../../shared/shared/utils/ruleSettings'
import { addDays } from '../../../../../../../catalogue/shared/utils/stayDates'
import { VEHICLES, type VehicleKind } from '../../../../../../../catalogue/shared/utils/vehicles'
import { boardDay } from '../../../../../../shared/utils/tripBoard'

interface RideCar { no: number, plate: string, words: string, kind: VehicleKind, driver: string | null, state: 'chosen' | 'asked' | 'lapsed', askedAt: string | null, back: number | null, problem: string | null }
interface Ride { cars: RideCar[], refused: boolean, units: number, booked: { kind: VehicleKind, seats: number }, people: number, bags: number | null, needsCar: boolean }
interface Pickup { lineId: string, code: string, label: string, date: string, time: string, units: number | null, unitLabel: string | null, surprise: boolean, driver: { name: string, phone: string, car: string, withGuest: boolean } | null, trip: { from: string, to: string, km: number, back: boolean } | null, /** Its owner keeps a list of cars (#1118) */ ride: Ride | null, /** Sold from that list, so nothing else goes */ listOnly: boolean, /** The guest pinned where the car finds them; its link opens on the day (#1307) */ gate: { open: boolean } | null }
interface Waiting { lineId: string, code: string, label: string, date: string, time: string, by: string, phone: string | null, asked: boolean }
const route = useRoute()
const toast = useToast()
const slug = computed(() => route.params.tenant_slug as string)
const { data: fresh, error, refresh } = await useFetch<{ canEdit: boolean, by: number, eveAt: number, today: string, pickups: Pickup[], waiting: Waiting[] }>(() => `/api/partner/${slug.value}/drivers`)
const { shown: data, stale } = useLastGood(fresh, error)

const waits = (p: Pickup) => p.ride ? p.ride.needsCar : !p.driver
const noCar = computed(() => (data.value?.pickups ?? []).filter(waits).length)
const days = computed(() => [...Map.groupBy(data.value?.pickups ?? [], p => p.date)])
const tomorrow = computed(() => data.value ? addDays(data.value.today, 1) : '')
const dayName = (d: string) => `${d === data.value?.today ? 'Today, ' : d === tomorrow.value ? 'Tomorrow, ' : ''}${boardDay(d)}`
const one = (k: VehicleKind) => VEHICLES[k].name
const booked = (r: Ride) => `${r.units > 1 ? `${r.units} ${VEHICLES[r.booked.kind].many}` : one(r.booked.kind)} booked. ${r.people === 1 ? '1 person' : `${r.people} people`}${r.bags ? `, ${r.bags === 1 ? '1 big bag' : `${r.bags} big bags`}` : ''}`
const askedAt = (iso: string) => iso.slice(11, 16)
/** What to do next with a ride, in a line */
function status(p: Pickup): { words: string, ok: boolean } {
  const r = p.ride
  if (!r) return p.driver ? { words: p.driver.withGuest ? 'The guest has the driver and the car' : 'The driver is known. The guest is sent it two hours before', ok: true } : { words: 'No driver yet', ok: false }
  const bad = r.cars.find(c => c.problem && c.state === 'chosen')
  if (bad) return { words: `${bad.plate} can't go now: ${bad.problem!.charAt(0).toLowerCase()}${bad.problem!.slice(1)}. Choose another`, ok: false }
  const asked = r.cars.find(c => c.state === 'asked')
  if (asked) return { words: `Asked the guest at ${askedAt(asked.askedAt!)}: is a smaller car all right?`, ok: false }
  if (r.cars.some(c => c.state === 'lapsed')) return { words: 'The guest didn\'t answer about the smaller car, so send one like they booked', ok: false }
  if (!r.needsCar) return { words: r.cars.length ? p.driver?.withGuest ? 'The guest has the plate and the driver\'s number' : 'The guest sees the car and the driver\'s first name' : 'The driver is known', ok: true }
  if (r.refused) return { words: 'The guest said no to the smaller car, so send one like they booked', ok: false }
  return { words: r.cars.length ? `${r.cars.length} of ${r.units} cars chosen` : 'No car yet', ok: false }
}
const cars = (r: Ride) => r.cars.filter(c => c.state !== 'lapsed')
/** The first of its cars still to choose */
const nextNo = (r: Ride) => Array.from({ length: r.units }, (_, i) => i + 1).find(n => !r.cars.some(c => c.no === n && c.state === 'chosen' && !c.problem)) ?? 1

const editing = ref<Pickup | null>(null)
const isOpen = computed({ get: () => !!editing.value, set: (v) => { if (!v) editing.value = null } })
const draft = ref({ name: '', phone: '', car: '' })
const busy = ref(false)
/** The last driver entered is likely the next one too */
const last = ref({ name: '', phone: '', car: '' })
function edit(p: Pickup) {
  draft.value = p.driver ? { name: p.driver.name, phone: p.driver.phone, car: p.driver.car } : { ...last.value }
  editing.value = p
}
/** The guest's own gate, for the driver alone: given when asked for, on the day, and written down */
const gates = ref<Record<string, string>>({})
async function guestGate(p: Pickup) {
  try {
    const { path } = await $fetch<{ path: string }>(`/api/partner/${slug.value}/drivers/${p.lineId}/gate`, { method: 'POST' })
    gates.value = { ...gates.value, [p.lineId]: `${location.origin}${path}` }
  }
  catch (e) { toast.add({ title: 'Not opened', description: fetchProblem(e).message, color: 'error' }) }
}
async function copyGate(url: string) {
  try {
    await navigator.clipboard.writeText(url)
    toast.add({ title: 'Copied. Send it to the driver and nobody else.', color: 'success' })
  }
  catch { toast.add({ title: 'Copying isn\'t allowed here', description: 'Press and hold the link to copy it.', color: 'warning' }) }
}
async function save() {
  busy.value = true
  try {
    await $fetch(`/api/partner/${slug.value}/drivers/${editing.value!.lineId}`, { method: 'PUT', body: draft.value })
    last.value = { ...draft.value }
    toast.add({ title: 'Saved. We send it to the guest two hours before the pick-up.', color: 'success' })
    editing.value = null
    await refresh()
  }
  catch (e) { toast.add({ title: 'Not saved', description: fetchProblem(e).message, color: 'error' }) }
  busy.value = false
}
</script>

<template>
  <UDashboardPanel id="partner-drivers">
    <template #header>
      <UDashboardNavbar title="Drivers">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <div class="flex max-w-xl flex-col gap-4">
        <UAlert v-if="stale" color="warning" variant="subtle" title="No signal, or no answer. This is as it was before."><template #actions><UButton label="Try again" color="neutral" variant="outline" @click="refresh()" /></template></UAlert>
        <UAlert v-if="error && !data" color="error" variant="subtle" title="Could not load your pick-ups" :description="error.statusMessage || error.message" />
        <template v-else-if="data">
          <p v-if="noCar" class="text-lg font-semibold text-highlighted">{{ noCar === 1 ? '1 ride has no car yet' : `${noCar} rides have no car yet` }}</p>
          <p class="text-sm text-muted">Say which car goes and who is driving by {{ ruleClockWords(data.eveAt) }} the evening before. After that we remind you. The guest gets the number plate and the driver's number two hours before the pick-up.</p>
          <p v-if="!data.pickups.length" class="rounded-xl border border-dashed border-default p-6 text-sm text-muted">No pick-ups coming up.</p>
          <section v-for="[date, pickups] in days" :key="date" class="flex flex-col gap-3" :aria-labelledby="`day-${date}`">
            <h2 :id="`day-${date}`" class="pt-2 font-semibold text-highlighted">{{ dayName(date) }}</h2>
            <div v-for="p in pickups" :key="p.lineId" class="flex flex-col gap-2 rounded-xl border bg-elevated p-4" :class="waits(p) ? 'border-warning' : 'border-default'">
              <b class="break-words">{{ p.time ? `${p.time}, ` : '' }}{{ p.trip ? `from ${p.trip.from}` : p.label }}</b>
              <span v-if="p.trip" class="text-sm">To {{ p.trip.to }}{{ p.trip.back ? ' and back' : '' }}, {{ p.trip.km }} km</span>
              <span class="text-sm text-muted">{{ p.ride ? booked(p.ride) : unitsText(p.units, p.unitLabel) }} · {{ p.code }}</span>
              <span v-if="p.surprise" class="text-sm font-bold text-error">Surprise: don't contact the person it's for</span>
              <ul v-if="p.ride && cars(p.ride).length" class="flex flex-col gap-2">
                <li v-for="c in cars(p.ride)" :key="c.no" class="flex items-center gap-3">
                  <FleetCarIcon :kind="c.kind" :goes="c.state === 'chosen' && !c.problem" :height="22" />
                  <span class="min-w-0 text-sm"><b class="inline-block whitespace-nowrap rounded border-2 border-inverted bg-default px-2 py-0.5 text-highlighted">{{ c.plate }}</b><span class="mt-1 block">{{ c.words }}{{ c.driver ? `, ${c.driver} driving` : '' }}</span></span>
                </li>
              </ul>
              <span v-else-if="p.driver" class="text-sm">{{ p.driver.name }} · {{ p.driver.phone }} · {{ p.driver.car }}</span>
              <p class="text-sm font-medium" :class="status(p).ok ? 'text-success' : 'text-warning'">{{ status(p).words }}</p>
              <div v-if="p.gate" class="flex flex-col gap-2 rounded-lg bg-muted p-3 text-sm">
                <template v-if="gates[p.lineId]">
                  <a :href="gates[p.lineId]" target="_blank" rel="noopener" class="break-all font-medium text-primary underline">{{ gates[p.lineId] }}</a>
                  <span>For the driver only: it is where the guest lives or stays. It stops after the trip.</span>
                  <UButton class="w-fit" color="neutral" variant="outline" icon="i-lucide-copy" label="Copy for the driver" @click="copyGate(gates[p.lineId]!)" />
                </template>
                <UButton v-else-if="p.gate.open && data.canEdit" class="w-fit" color="neutral" variant="outline" icon="i-lucide-map-pin" label="Get the guest's gate" @click="guestGate(p)" />
                <span v-else>The guest has pinned their gate. {{ p.gate.open ? 'An owner or admin can get its link.' : 'Its link opens here on the day.' }}</span>
              </div>
              <div v-if="data.canEdit" class="flex flex-wrap gap-2">
                <template v-if="p.ride">
                  <UButton v-if="p.ride.needsCar" block icon="i-lucide-car" :label="p.ride.units > 1 ? `Choose car ${nextNo(p.ride)} of ${p.ride.units}` : 'Choose the car'" :to="`/admin/${slug}/partner/drivers/${p.lineId}?no=${nextNo(p.ride)}`" />
                  <template v-else>
                    <UButton v-for="c in p.ride.cars" :key="c.no" color="neutral" variant="outline" :label="p.ride.units > 1 ? `Change ${c.plate}` : 'Change'" :to="`/admin/${slug}/partner/drivers/${p.lineId}?no=${c.no}`" />
                  </template>
                </template>
                <UButton v-if="!p.listOnly && (!p.ride || p.ride.needsCar || !p.ride.cars.length)" class="w-fit" :color="p.driver || p.ride ? 'neutral' : 'primary'" :variant="p.driver || p.ride ? 'outline' : 'solid'" icon="i-lucide-user" :label="p.driver ? 'Change the driver' : p.ride ? 'A car not on your list' : 'Add the driver'" @click="edit(p)" />
              </div>
            </div>
          </section>
          <section v-if="data.waiting.length" class="flex flex-col gap-3" aria-labelledby="waiting-h">
            <h2 id="waiting-h" class="pt-2 font-semibold text-highlighted">Your partners' rides with no car yet</h2>
            <ul class="divide-y divide-default rounded-xl border border-default bg-elevated">
              <li v-for="w in data.waiting" :key="w.lineId" class="flex flex-col gap-0.5 p-4 text-sm">
                <b>{{ dayName(w.date) }}{{ w.time ? `, ${w.time}` : '' }}</b>
                <span>{{ w.label }}</span>
                <span class="text-muted">{{ w.by }}<template v-if="w.phone"> · <ULink :to="`tel:${w.phone}`" class="font-medium text-primary">{{ w.phone }}</ULink></template> · {{ w.code }}</span>
                <span v-if="w.asked" class="font-medium text-warning">The guest has been asked about a smaller car</span>
              </li>
            </ul>
          </section>
        </template>
      </div>
      <UModal v-model:open="isOpen" title="Who is driving?" :description="editing ? `${editing.label}, ${boardDay(editing.date)}` : ''">
        <template #body>
          <form id="partner-driver" @submit.prevent="save">
            <DriverFields v-model="draft" />
          </form>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton label="Cancel" color="neutral" variant="ghost" @click="editing = null" />
            <UButton type="submit" form="partner-driver" label="Save" :loading="busy" />
          </div>
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
