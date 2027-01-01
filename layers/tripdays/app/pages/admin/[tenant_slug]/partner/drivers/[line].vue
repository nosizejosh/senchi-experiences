<script setup lang="ts">
/** Which car goes for one ride, and who drives it (#1123, D533, D534; canvas "Rides: the price, and which car", 8). Only what is free then can be tapped; the server looks again when it is sent. docs/manual/23-partners.md */
import { fetchProblem } from '../../../../../../../booking/shared/utils/staff'
import { formatCedis } from '../../../../../../../catalogue/shared/utils/money'
import { VEHICLES, type VehicleKind } from '../../../../../../../catalogue/shared/utils/vehicles'
import { shortDay } from '../../../../../../../booking/shared/utils/partnerPortal'
import { boardDay } from '../../../../../../shared/utils/tripBoard'

interface Choice { id: string, plate: string, words: string, kind: VehicleKind, seats: number, bigBags: number, fit: 'same' | 'bigger' | 'smaller', why: string | null, now: boolean, paid: number | null, back: number | null }
interface Ready { line: string, no: number, units: number, label: string, date: string, time: string, people: number, bags: number | null, booked: { kind: VehicleKind, seats: number }, outFrom: string, outUntil: string | null, paidNow: number | null, askUntil: string, choices: Choice[], drivers: { name: string, phone: string, why: string | null }[], driver: { name: string, phone: string } | null }
const route = useRoute()
const toast = useToast()
const slug = route.params.tenant_slug as string
const no = Math.max(1, Number(route.query.no) || 1)
const at = `/api/partner/${slug}/drivers/${route.params.line}/cars`
const back = `/admin/${slug}/partner/drivers`
const { data: fresh, error, refresh } = await useFetch<Ready>(at, { query: { no } })
// The choice on screen stays when the signal goes (#1271)
const { shown: data, stale } = useLastGood<Ready>(fresh, error)

const car = ref<string | null>(data.value?.choices.find(c => c.now && !c.why)?.id ?? null)
const driver = ref<string | null>(data.value?.driver?.phone ?? null)
/** Somebody they haven't sent before */
const other = ref(!data.value?.drivers.length)
const draft = ref({ name: '', phone: '' })
const chosen = computed(() => data.value?.choices.find(c => c.id === car.value) ?? null)
const who = computed(() => other.value ? draft.value : data.value?.drivers.find(d => d.phone === driver.value) ?? null)
const GROUPS = [{ fit: 'same', title: 'What they booked' }, { fit: 'bigger', title: 'Bigger, for the same price' }, { fit: 'smaller', title: 'Smaller, if the guest says yes' }] as const
const groups = computed(() => GROUPS.map(g => ({ ...g, cars: (data.value?.choices ?? []).filter(c => c.fit === g.fit && !c.why) })).filter(g => g.cars.length))
const cant = computed(() => (data.value?.choices ?? []).filter(c => c.why))
const one = computed(() => data.value ? VEHICLES[data.value.booked.kind].one : 'car')
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
const people = computed(() => data.value?.people === 1 ? '1 person' : `${data.value?.people} people`)
const closes = computed(() => data.value ? `${data.value.askUntil.slice(11, 16)} on ${shortDay(data.value.askUntil.slice(0, 10))}` : '')
const ready = computed(() => !!chosen.value && !!who.value?.name.trim() && !!who.value.phone.trim())

const busy = ref(false)
const problem = ref<string | null>(null)
async function send() {
  if (!ready.value) return
  busy.value = true
  problem.value = null
  try {
    const { asked } = await $fetch<{ asked: boolean }>(at, { method: 'PUT', body: { no, vehicle: chosen.value!.id, name: who.value!.name, phone: who.value!.phone, ...(chosen.value!.fit === 'smaller' ? { back: chosen.value!.back } : {}) } })
    toast.add({ title: asked ? 'The guest is being asked. We email you their answer.' : `${chosen.value!.plate} goes.`, color: 'success' })
    await navigateTo(back)
  }
  catch (e) {
    problem.value = fetchProblem(e).message
    await refresh()
    if (data.value?.choices.find(c => c.id === car.value)?.why) car.value = null
  }
  busy.value = false
}
</script>

<template>
  <UDashboardPanel id="partner-ride-car">
    <template #header>
      <UDashboardNavbar title="Which car goes?">
        <template #leading>
          <UButton icon="i-lucide-chevron-left" color="neutral" variant="ghost" :to="back" aria-label="Back to Drivers" />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <div class="flex w-full max-w-xl flex-col gap-5">
        <UAlert v-if="stale" color="warning" variant="subtle" title="No signal, or no answer. This is as it was before."><template #actions><UButton label="Try again" color="neutral" variant="outline" @click="refresh()" /></template></UAlert>
        <UAlert v-if="error && !data" color="warning" variant="subtle" :title="fetchProblem(error).message"><template #actions><UButton label="Try again" color="neutral" variant="outline" @click="refresh()" /></template></UAlert>
        <template v-else-if="data">
          <div>
            <p class="text-sm text-muted">{{ boardDay(data.date) }}{{ data.time ? `, ${data.time}` : '' }}{{ data.units > 1 ? ` · car ${data.no} of ${data.units}` : '' }}</p>
            <p class="font-semibold text-highlighted">{{ data.label }}</p>
            <p class="text-sm text-muted">{{ VEHICLES[data.booked.kind].name }} booked. {{ people }}{{ data.bags ? `, ${data.bags === 1 ? '1 big bag' : `${data.bags} big bags`}` : '' }}. Out from {{ data.outFrom }}{{ data.outUntil ? ` to about ${data.outUntil}` : ', for the rest of the day' }}.</p>
          </div>

          <UAlert v-if="!groups.length" color="warning" variant="subtle" title="None of your cars is free and ready then" description="What is in the way is below each one. If nothing can go, ring us." />
          <fieldset v-for="g in groups" :key="g.fit" class="flex flex-col gap-2">
            <legend class="mb-2 font-semibold text-highlighted">{{ g.title }}</legend>
            <label v-for="c in g.cars" :key="c.id" class="flex min-h-16 cursor-pointer items-center gap-3 rounded-xl border p-3 has-focus-visible:outline-2 has-focus-visible:outline-primary" :class="car === c.id ? 'border-primary bg-primary/10 ring-1 ring-primary' : 'border-accented bg-elevated'">
              <input v-model="car" type="radio" name="car" :value="c.id" class="sr-only">
              <span class="flex w-20 shrink-0 justify-center"><FleetCarIcon :kind="c.kind" :height="22" /></span>
              <span class="min-w-0 text-sm">
                <b class="inline-block whitespace-nowrap rounded border-2 border-inverted bg-default px-2 py-0.5 text-highlighted">{{ c.plate }}</b>
                <span class="mt-1 block">{{ c.words }}, {{ c.seats }} {{ c.seats === 1 ? 'seat' : 'seats' }}</span>
                <span v-if="data.bags || c.fit === 'smaller'" class="block text-muted">Takes {{ c.bigBags === 1 ? '1 big bag' : `${c.bigBags} big bags` }}</span>
              </span>
              <UIcon v-if="car === c.id" name="i-lucide-check" class="ml-auto size-5 shrink-0 text-primary" />
            </label>
          </fieldset>
          <div v-if="cant.length" class="text-sm text-muted">
            <p class="font-medium">Not for this ride</p>
            <ul class="mt-1 space-y-0.5"><li v-for="c in cant" :key="c.id">{{ c.plate }}: {{ lower(c.why!) }}</li></ul>
          </div>

          <fieldset v-if="groups.length" class="flex flex-col gap-2">
            <legend class="mb-2 font-semibold text-highlighted">Who is driving?</legend>
            <label v-for="d in data.drivers" :key="d.phone" class="flex min-h-13 items-center gap-3 rounded-xl border px-4 py-3 has-focus-visible:outline-2 has-focus-visible:outline-primary" :class="d.why ? 'border-dashed border-default text-muted' : !other && driver === d.phone ? 'cursor-pointer border-primary bg-primary/10 ring-1 ring-primary' : 'cursor-pointer border-accented bg-elevated'">
              <input v-model="driver" type="radio" name="driver" :value="d.phone" :disabled="!!d.why" class="sr-only" @change="other = false">
              <span class="min-w-0 flex-1"><b>{{ d.name }}</b><span class="block text-sm text-muted">{{ d.why ?? d.phone }}</span></span>
              <span v-if="!other && driver === d.phone" class="text-sm font-semibold text-primary">Driving</span>
            </label>
            <UButton v-if="!other" class="w-fit" color="neutral" variant="ghost" icon="i-lucide-plus" label="Somebody else" @click="other = true; driver = null" />
            <div v-else class="space-y-3 rounded-xl border border-default p-4">
              <UFormField label="Driver's name" required><UInput v-model="draft.name" class="w-full" autocomplete="off" maxlength="80" /></UFormField>
              <UFormField label="Driver's phone" required><UInput v-model="draft.phone" class="w-full" type="tel" autocomplete="off" placeholder="024 123 4567" /></UFormField>
              <UButton v-if="data.drivers.length" size="sm" color="neutral" variant="ghost" label="Choose from the list" @click="other = false" />
            </div>
          </fieldset>

          <section v-if="chosen?.fit === 'smaller'" class="rounded-xl bg-primary/10 p-4 text-sm">
            <p class="font-semibold text-highlighted">We ask the guest first</p>
            <p class="mt-1">
              If they say yes, <template v-if="chosen.paid != null && data.paidNow != null && chosen.paid !== data.paidNow">you're paid {{ formatCedis(chosen.paid) }} for this car, not {{ formatCedis(data.paidNow) }}, and </template>{{ chosen.back ? `they get ${formatCedis(chosen.back)} back` : 'it goes, and the price stays as it is' }}. If they say no, or nothing by {{ closes }}, a {{ one }} goes.
            </p>
          </section>
          <UAlert v-if="problem" color="error" variant="subtle" :title="problem" role="alert" />
          <div v-if="groups.length">
            <UButton block size="lg" :disabled="!ready" :loading="busy" :label="chosen?.fit === 'smaller' ? 'Ask the guest' : 'Send this car'" @click="send" />
            <p v-if="chosen?.fit !== 'smaller'" class="mt-2 text-sm text-muted">The guest sees the car and the driver's first name now. The number plate and the phone number show two hours before the pick-up.</p>
          </div>
        </template>
      </div>
    </template>
  </UDashboardPanel>
</template>
