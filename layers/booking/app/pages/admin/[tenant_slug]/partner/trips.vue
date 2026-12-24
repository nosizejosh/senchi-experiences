<script setup lang="ts">
/**
 * Trips (#64, D169): the partner's own stops by day, coming up or past, with
 * what they're paid and where each stands. Booking codes only: guests' names
 * and numbers stay with 82Brands. docs/manual/23-partners.md
 */
import { formatCedis } from '../../../../../../catalogue/shared/utils/money'
import { TRIP_STATE_LABEL, answerBy, unitsText, type PartnerTripState } from '../../../../../shared/utils/partnerPortal'
import { ghanaDate } from '../../../../../shared/utils/receipt'

interface Stop { lineId: string, code: string, host: string, label: string, onDate: string, startTime: string, units: number | null, unitLabel: string | null, toPartnerPesewas: number | null, partnerDueAt: string | null, state: PartnerTripState, surprise?: boolean, /** An airport pick-up's flight (#540) */ arrival?: { flight: string, at: string, people: number, childSeats: number, bags: number, out?: true, nextDay?: true } | null }

const route = useRoute()
const slug = computed(() => route.params.tenant_slug as string)
const when = ref<'upcoming' | 'past'>(route.query.when === 'past' ? 'past' : 'upcoming')
const { data, error } = await useFetch<{ when: string, stops: Stop[] }>(() => `/api/partner/${slug.value}/trips`, { query: { when } })

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const dayHeading = (d: string) => `${DAYS[new Date(`${d}T12:00:00Z`).getUTCDay()]} ${ghanaDate(d)}`
const days = computed(() => {
  const out: { date: string, stops: Stop[] }[] = []
  for (const s of data.value?.stops ?? []) {
    const last = out.at(-1)
    if (last?.date === s.onDate) last.stops.push(s)
    else out.push({ date: s.onDate, stops: [s] })
  }
  return out
})
const hosts = computed(() => new Set((data.value?.stops ?? []).map(s => s.host)).size)
const tone = (s: PartnerTripState) => s === 'to_answer' ? 'warning' as const : ['booked', 'said_yes'].includes(s) ? 'success' as const : 'error' as const
const tabs = [{ label: 'Coming up', value: 'upcoming' }, { label: 'Past', value: 'past' }]
// A photographer's stops link to their set for the group's album (#587)
const { data: photoSets } = await useFetch<{ sets: { lineId: string, count: number }[] }>(() => `/api/partner/${slug.value}/photo-sets`, { lazy: true, server: false, default: () => ({ sets: [] }) })
const photosFor = (lineId: string) => photoSets.value?.sets.find(x => x.lineId === lineId)
</script>

<template>
  <UDashboardPanel id="partner-trips">
    <template #header>
      <UDashboardNavbar title="Trips">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <div class="flex flex-col gap-4 max-w-xl">
        <UTabs v-model="when" :items="tabs" :content="false" class="w-fit" />
        <UAlert v-if="error" color="error" variant="subtle" title="Could not load your trips" :description="error.statusMessage || error.message" />
        <p v-else-if="data && !days.length" class="text-sm text-muted">
          {{ when === 'upcoming' ? 'Nothing coming up yet.' : 'No past trips yet.' }}
        </p>
        <section v-for="d in days" :key="d.date" class="flex flex-col gap-2" :aria-label="dayHeading(d.date)">
          <h2 class="text-xs font-bold uppercase tracking-wide text-muted">
            {{ dayHeading(d.date) }}
          </h2>
          <div v-for="s in d.stops" :key="s.lineId" class="rounded-xl border bg-elevated p-4 flex flex-col gap-1" :class="s.state === 'to_answer' ? 'border-warning' : 'border-default'">
            <div class="flex justify-between gap-3">
              <b>{{ s.startTime ? `${s.startTime} · ` : '' }}{{ s.label }}</b>
              <UBadge :color="tone(s.state)" variant="subtle" class="shrink-0 self-start" :label="TRIP_STATE_LABEL[s.state]" />
            </div>
            <span class="text-sm text-muted">
              {{ unitsText(s.units, s.unitLabel) }} · {{ s.toPartnerPesewas != null ? `${formatCedis(s.toPartnerPesewas)} to you` : 'rate to be confirmed' }} · {{ s.code }}<template v-if="hosts > 1"> · {{ s.host }}</template><template v-if="s.state === 'to_answer' && s.partnerDueAt"> · answer by {{ answerBy(s.partnerDueAt) }}</template>
            </span>
            <span v-if="s.arrival" class="text-sm font-semibold">{{ arrivalWords(s.arrival) }}</span>
            <span v-if="s.surprise" class="text-sm font-bold text-error">Surprise: don't contact the person it's for</span>
            <ULink v-if="s.state === 'to_answer'" :to="`/admin/${slug}/partner`" class="text-sm font-bold text-primary">Answer it</ULink>
            <ULink v-if="photosFor(s.lineId)" :to="`/admin/${slug}/partner/photos?line=${s.lineId}`" class="text-sm font-bold text-primary">Photos for the group ({{ photosFor(s.lineId)!.count }})</ULink>
          </div>
        </section>
        <p class="text-sm text-muted">
          Guests' names and numbers stay with 82Brands. A cancelled stop you're owed a share of shows on Your money.
        </p>
      </div>
    </template>
  </UDashboardPanel>
</template>
