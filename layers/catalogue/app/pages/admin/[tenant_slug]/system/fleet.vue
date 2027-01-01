<script setup lang="ts">
/**
 * System → Cars for hire (#1118, D527, D528): owners waiting for 82Brands'
 * yes to a car, to a change of its type, seats or price, or to a paper, the
 * longest wait first; then the limits and the two lists. Sys-admins only.
 * docs/manual/97-your-cars.md
 */
import { needsYes, type VehicleType } from '../../../../../shared/utils/fleet'

interface Owner { id: string, name: string, slug: string, since: string, types: VehicleType[], dayFuel: string, cars: FleetCarData[] }
const toast = useToast()
const { data, error, refresh } = await useFetch<{ owners: Owner[] }>('/api/admin/vehicles', { key: 'admin-vehicles' })
/** What owners' trips cost, waiting for a yes (#1121, D531) */
interface Trips { orgId: string, name: string, since: string, seenAt: string, first: boolean, changes: string[] }
const { data: trips, refresh: refreshTrips } = await useFetch<{ waiting: Trips[] }>('/api/admin/ride-terms', { key: 'admin-ride-terms' })
async function answerTrips(t: Trips, yes: boolean) {
  busy.value = `trips-${t.orgId}`
  try {
    await $fetch('/api/admin/ride-terms/answer', { method: 'POST', body: { orgId: t.orgId, seenAt: t.seenAt, yes, ...(words.value[t.orgId]?.trim() ? { words: words.value[t.orgId]!.trim() } : {}) } })
    toast.add({ title: yes ? 'Trips are priced by it, and its owner hears by email' : 'Its owner reads why', color: 'success' })
    words.value = {}
    await refreshTrips()
  }
  catch (e) { failed(e) }
  finally { busy.value = '' }
}
const busy = ref('')
const failed = (e: unknown) => toast.add({ title: 'Not saved', description: asApiError(e)?.data?.statusMessage ?? 'Try again.', color: 'error' })

/** Cars never looked at, answered together: a row each, read before the one button */
const fresh = (o: Owner) => o.cars.filter(c => !c.cleared && c.price)
async function answer(key: string, cars: FleetCarData[], body: { yes: boolean, note?: string, reason?: string }, done: string) {
  busy.value = key
  try {
    await $fetch('/api/admin/vehicles/answer', { method: 'POST', body: { cars: cars.map(c => ({ id: c.id, seenAt: c.seenAt })), ...body } })
    toast.add({ title: done, color: 'success' })
    words.value = {}
    await refresh()
  }
  catch (e) { failed(e) }
  finally { busy.value = '' }
}
/** What is typed beside each answer, by the car it is about */
const words = ref<Record<string, string>>({})
</script>

<template>
  <div class="space-y-6 p-4 pb-16 sm:p-6">
    <div class="space-y-1">
      <h1 class="text-xl font-semibold text-highlighted">
        Cars for hire
      </h1>
      <p class="max-w-3xl text-sm text-muted">
        A partner's car can go once we've said yes to it and checked its papers. Afterwards only a new type, number of seats, price or paper comes back here.
      </p>
    </div>
    <UAlert v-if="error" color="error" variant="subtle" title="This didn't load" :description="asApiError(error)?.data?.statusMessage ?? 'Try again in a moment.'" />
    <template v-else-if="data">
      <UCard v-if="!data.owners.length && !trips?.waiting.length">
        <p class="text-sm text-muted">
          Nothing waits. A car comes here when its owner adds it.
        </p>
      </UCard>
      <UCard v-for="o in data.owners" :key="o.id">
        <template #header>
          <h2 class="font-semibold text-highlighted">
            {{ o.name }}
          </h2>
          <p class="text-sm text-muted">
            Waiting since {{ fleetDay(o.since.slice(0, 10)) }}
          </p>
        </template>
        <div class="flex flex-col gap-8">
          <section v-if="fresh(o).length" class="flex flex-col gap-3">
            <h3 class="font-medium text-highlighted">
              New cars ({{ fresh(o).length }})
            </h3>
            <FleetCarsToRead :cars="fresh(o)" :types="o.types" :day-fuel="o.dayFuel" />
            <UButton class="self-start" :label="fresh(o).length === 1 ? 'Say yes to this car' : `Say yes to all ${fresh(o).length}`" :loading="busy === `new-${o.id}`" @click="answer(`new-${o.id}`, fresh(o), { yes: true }, 'They hear from us by email')" />
          </section>

          <section v-if="o.cars.some(c => c.asked)" class="flex flex-col gap-3">
            <h3 class="font-medium text-highlighted">
              Changes to a car's type, seats or price
            </h3>
            <div v-for="c in o.cars.filter(x => x.asked)" :key="c.id" class="flex flex-col gap-3 rounded-lg border border-default p-4 text-sm">
              <p><b class="text-highlighted">{{ c.plate }}</b>, {{ fleetCarName(c) }}</p>
              <ul>
                <li v-for="f in needsYes(c, c.asked!)" :key="f">
                  {{ clearedWords(f, c[f], c.asked![f], o.types) }}
                </li>
              </ul>
              <UFormField label="Why, in a few words" help="Kept with the change. If you don't take it, its owner reads this.">
                <UInput v-model="words[c.id]" :maxlength="300" class="w-full max-w-xl" />
              </UFormField>
              <div class="flex flex-wrap gap-2">
                <UButton label="Take the change" :disabled="(words[c.id] ?? '').trim().length < 3" :loading="busy === c.id" @click="answer(c.id, [c], { yes: true, reason: words[c.id] }, 'The car has changed, and its owner hears by email')" />
                <UButton label="Don't take it" color="neutral" variant="outline" :disabled="(words[c.id] ?? '').trim().length < 3 || busy === c.id" @click="answer(c.id, [c], { yes: false, note: words[c.id] }, 'Its owner reads why')" />
              </div>
            </div>
          </section>

          <FleetPapersToCheck :cars="o.cars" @answered="refresh()" />
        </div>
      </UCard>
      <UCard v-for="t in trips?.waiting ?? []" :key="t.orgId">
        <template #header>
          <h2 class="font-semibold text-highlighted">
            {{ t.name }}: what its trips cost
          </h2>
          <p class="text-sm text-muted">
            Waiting since {{ fleetDay(t.since.slice(0, 10)) }}
          </p>
        </template>
        <div class="flex flex-col gap-3 text-sm">
          <ul>
            <li v-for="c in t.changes" :key="c">
              {{ c }}
            </li>
          </ul>
          <UFormField :label="t.first ? 'A note, if you don\'t take it' : 'Why, in a few words'" help="Kept with the change. If you don't take it, its owner reads this.">
            <UInput v-model="words[t.orgId]" :maxlength="300" class="w-full max-w-xl" />
          </UFormField>
          <div class="flex flex-wrap gap-2">
            <UButton label="Say yes" :disabled="!t.first && (words[t.orgId] ?? '').trim().length < 3" :loading="busy === `trips-${t.orgId}`" @click="answerTrips(t, true)" />
            <UButton label="Don't take it" color="neutral" variant="outline" :disabled="(words[t.orgId] ?? '').trim().length < 3 || busy === `trips-${t.orgId}`" @click="answerTrips(t, false)" />
          </div>
        </div>
      </UCard>
      <AdminRuleSettings group="fleet" @saved="refresh" />
      <AdminRuleSettings group="rides" />
      <FleetLists list="types" @saved="refresh" />
      <FleetLists list="areas" @saved="refresh" />
    </template>
  </div>
</template>
