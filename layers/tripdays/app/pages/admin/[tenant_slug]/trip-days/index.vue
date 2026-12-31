<script setup lang="ts">
/**
 * Trip days (#1112, D474, D475): today's and tomorrow's trips for whoever is
 * on duty, the ones that need something first. It refreshes by itself, and a
 * call's own link opens on it. Refused on the server to anyone who isn't a
 * sys-admin or on the roster. docs/manual/82-trip-days.md
 */
import { useLastGood } from '../../../../composables/useLastGood'
import { fetchProblem } from '../../../../../../booking/shared/utils/staff'
import { distanceMetres } from '../../../../../../booking/shared/utils/liveDay'
import { hospitalsNear } from '../../../../../shared/utils/runbooks'
import { callWords, tripNeeds, type Board, type BoardTrip } from '../../../../../shared/utils/tripBoard'

const route = useRoute()
const toast = useToast()
const { user } = useAuth()
const sysAdmin = computed(() => (user.value as { role?: string } | null)?.role === 'sys-admin')
// Set before anything is awaited, or it would never run (#985)
const reload = ref<() => Promise<void>>()
useIntervalFn(() => { if (document.visibilityState === 'visible') void reload.value?.() }, 30_000)
const { data, error, refresh } = await useFetch<Board>('/api/trip-days')
reload.value = async () => { await refresh() }
const { shown: board, stale } = useLastGood<Board>(data, error)

const day = ref<'yesterday' | 'today' | 'tomorrow'>('today')
/** The numbers, whatever stop it is about or none */
const emergency = ref(false)
const waiting = (trips: BoardTrip[]) => trips.filter(t => tripNeeds(t).some(n => n !== 'money')).length
const tabs = computed(() => (['yesterday', 'today', 'tomorrow'] as const).map(d => ({ value: d, label: `${{ yesterday: 'Yesterday', today: 'Today', tomorrow: 'Tomorrow' }[d]} (${board.value?.trips[d].length ?? 0})`, badge: waiting(board.value?.trips[d] ?? []) || undefined })))
const trips = computed(() => board.value?.trips[day.value] ?? [])
// A call's link opens on the call; tomorrow's trips are first when they are what it is about
const opened = computed(() => board.value?.calls.find(c => c.id === route.query.call))
const calls = computed(() => [...(board.value?.calls ?? [])].sort((a, b) => Number(b.id === route.query.call) - Number(a.id === route.query.call)))
if (opened.value && board.value!.trips.tomorrow.some(t => t.stops.some(s => s.call?.id === opened.value!.id))) day.value = 'tomorrow'

const busy = ref<string | null>(null)
async function take(id: string) {
  busy.value = id
  const about = board.value?.calls.find(c => c.id === id)
  try {
    const r = await $fetch<{ mine: boolean, by: string }>(`/api/trip-days/calls/${id}/take`, { method: 'POST' })
    toast.add({ title: r.mine ? 'It\'s yours. Nobody else is called.' : `${r.by} has it already.`, color: r.mine ? 'success' : 'neutral' })
  }
  catch (e) {
    toast.add({ title: 'Not taken', description: fetchProblem(e).message, color: 'error' })
  }
  await refresh()
  busy.value = null
  if (about?.incident) await navigateTo(`/admin/${route.params.tenant_slug}/trip-days/incidents/${about.incident}`)
  else if (about?.field) await navigateTo(`/admin/${route.params.tenant_slug}/trip-days/field`)
}
const roster = ref(false)
</script>

<template>
  <UDashboardPanel id="trip-days">
    <template #header>
      <UDashboardNavbar title="Trip days">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <UButton v-if="board" icon="i-lucide-siren" label="Emergency" color="error" @click="emergency = true" />
          <UButton icon="i-lucide-book-open-check" label="Runbooks" color="neutral" variant="ghost" class="hidden sm:inline-flex" :to="`/admin/${route.params.tenant_slug}/trip-days/runbooks`" />
          <UButton icon="i-lucide-users" label="Roster" color="neutral" variant="outline" class="hidden sm:inline-flex" @click="roster = true" />
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <div class="flex w-full max-w-3xl flex-col gap-4">
        <UAlert v-if="error && !board" color="error" variant="subtle" title="Could not load the trips" :description="error.statusMessage || error.message" />
        <template v-else-if="board">
          <UAlert v-if="stale" color="warning" variant="subtle" icon="i-lucide-wifi-off" :title="stale" />
          <section v-if="board.incidents.length" class="flex flex-col gap-2" aria-label="What went wrong">
            <IncidentRow v-for="i in board.incidents" :key="i.id" :incident="i" :within="board.within" />
          </section>
          <section v-if="calls.length" class="flex flex-col gap-2" aria-label="Calls">
            <div v-for="c in calls" :key="c.id" class="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-error p-4">
              <div class="min-w-0">
                <b class="block break-words text-highlighted">{{ c.title }}</b>
                <span class="text-sm text-muted">{{ callWords(c) }}</span>
              </div>
              <UButton size="lg" label="I've got it" icon="i-lucide-hand" :loading="busy === c.id" @click="take(c.id)" />
            </div>
          </section>
          <p class="text-sm text-muted">
            <template v-if="board.onDuty.length">On duty today: <b class="text-default">{{ board.onDuty.join(', then ') }}</b>.</template>
            <template v-else>Nobody is on duty today, so calls go to the attention addresses. <UButton v-if="sysAdmin" size="sm" variant="link" class="p-0" label="Set the roster" @click="roster = true" /></template>
          </p>
          <UTabs v-model="day" :items="tabs" :content="false" class="w-fit" />
          <p v-if="!trips.length" class="rounded-xl border border-dashed border-default p-6 text-sm text-muted">No trips {{ day }}.</p>
          <TripDayTrip v-for="t in trips" :key="`${day}-${t.code}`" :trip="t" :staff="sysAdmin" :details-by="board.detailsBy" :board="board" @changed="refresh()" @take="take" />
          <div class="flex flex-wrap gap-2">
            <UButton color="neutral" variant="outline" icon="i-lucide-history" label="What went wrong before" :to="`/admin/${route.params.tenant_slug}/trip-days/incidents`" />
            <UButton v-if="board.field" color="neutral" variant="outline" icon="i-lucide-map-pinned" label="From the field" :to="`/admin/${route.params.tenant_slug}/trip-days/field`" />
            <UButton class="sm:hidden" color="neutral" variant="outline" icon="i-lucide-users" label="Roster" @click="roster = true" />
            <UButton class="sm:hidden" color="neutral" variant="outline" icon="i-lucide-book-open-check" label="Runbooks" :to="`/admin/${route.params.tenant_slug}/trip-days/runbooks`" />
          </div>
          <AdminRuleSettings v-if="sysAdmin" group="trip_days" @saved="refresh()" />
        </template>
      </div>
      <USlideover v-if="board" v-model:open="emergency" title="Emergency" description="Ring first. Then find the stop and tap Something's wrong.">
        <template #body>
          <EmergencyPanel :numbers="board.emergency.numbers" :near="hospitalsNear(null, board.emergency.hospitals, distanceMetres)" :today="board.today" :number-days="board.numberDays" :hospital-km="board.hospitalKm" />
        </template>
      </USlideover>
      <DutyRoster v-model:open="roster" :can-edit="sysAdmin" @saved="refresh()" />
    </template>
  </UDashboardPanel>
</template>
