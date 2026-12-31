<script setup lang="ts">
/**
 * The reading part of a product's page (#248): what the price covers, who
 * runs it (#194, only facts on file) and when it runs (#179). The page
 * renders it with `hydrate-never`: drawn on the server and never hydrated.
 * Keep it free of anything that needs JavaScript; links are plain links.
 */
interface Rule { daysOfWeek: number[], startTimes: string[], from: string, until: string | null, places?: number, minNights?: number }
const props = defineProps<{
  experience: {
    kind: string
    included: string[]
    excluded: string[]
    partnerName: string
    partnerSlug: string
    ownProduct: boolean
    partnerType: string | null
    trust: { triedOn?: string | null, triedIn: string | null, checks?: Array<{ kind: string, line: string, badge: string, until: string }>, licence: 'valid' | 'on_file' | 'expired' | null, licenceUntil: string | null, insuranceUntil: string | null, safety?: 'water' | 'road' | null } | null
    /** From guests who went (#742); null until enough have rated it */
    rating?: { average: number, count: number, words: string[] } | null
    draft: boolean
    minNights?: number
    guestPricePesewas?: number | null
    rates?: StayRates | null
    schedule: { rules: Rule[], closedDates: string[], soldOut?: Array<{ date: string, times: string[] | null }>, changedDates?: Array<{ date: string, places: number }> } | null
  }
}>()
const e = computed(() => props.experience)
const today = new Date().toISOString().slice(0, 10)
/** What each night costs (#209), when weekend or peak nights cost more */
const rates = computed(() => rateRows(e.value.guestPricePesewas ?? null, e.value.rates, today))
const peakNights = computed(() => e.value.rates?.peakMinNights && e.value.rates.peakMinNights > (e.value.minNights ?? 1) && e.value.rates.peakDates.some(d => d.to >= today) ? e.value.rates.peakMinNights : null)
const niceDay = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
/** When it runs (#179): days and times always; places only if the partner shows them */
const runs = computed(() => (e.value.schedule?.rules ?? []).map(r => ({
  text: whenItRuns(r),
  places: r.places,
  // Fewer nights refused from these days (#215, #249: this line never reached the page before)
  minNights: r.minNights,
  dates: [r.from > today ? `from ${niceDay(r.from)}` : '', r.until ? `until ${niceDay(r.until)}` : ''].filter(Boolean).join(' ')
})))
/** Sold out before the guest tries to book (#734): the next few dates, each with its times when others still run */
const soldOut = computed(() => (e.value.schedule?.soldOut ?? []).map(d => d.times?.length ? `${niceDay(d.date)} at ${d.times.join(' and ')}` : niceDay(d.date)))
/** Who runs this (#194, #136): one line per fact on file and in date; the guide speaks as "I" */
const trustLines = computed(() => {
  const t = e.value.trust
  if (!t) return []
  const out: Array<{ text: string, warn?: boolean }> = []
  if (t.triedOn) out.push({ text: `I tried it in person on ${dayMonthYear(t.triedOn)}.` })
  else if (t.triedIn) out.push({ text: `I tried it in person in ${monthYear(t.triedIn)}.` })
  for (const c of t.checks ?? []) out.push({ text: `${c.line}, until ${monthYear(c.until)}.` })
  return out
})
const safety = computed(() => e.value.trust?.safety ? { title: e.value.trust.safety === 'water' ? 'On the water' : 'On the road', text: SAFETY_NOTES[e.value.trust.safety] } : null)
</script>

<template>
  <div>
    <!-- Prices by night (#209) -->
    <section v-if="rates.length" class="mt-6" aria-labelledby="rates-h">
      <h2 id="rates-h" class="font-heading text-lg mb-2">What a night costs</h2>
      <ul class="space-y-1 text-sm">
        <li v-for="r in rates" :key="r.rate"><span class="font-semibold">{{ formatCedis(r.pricePesewas) }}</span> {{ r.rate === 'peak' ? 'on peak dates' : r.rate === 'weekend' ? r.when : r.when.toLowerCase() }}<template v-if="r.dates"> ({{ peakDatesText(r.dates) }})</template></li>
      </ul>
      <p v-if="peakNights" class="mt-1 text-sm text-theme-muted">At least {{ peakNights }} nights when you arrive on a peak date.</p>
    </section>
    <section v-if="e.included.length || e.excluded.length" class="mt-6 grid gap-4 sm:grid-cols-2" aria-label="What the price covers">
      <div v-if="e.included.length">
        <h2 class="font-heading text-lg mb-2">Included</h2>
        <ul class="list-disc pl-5 space-y-1 text-sm">
          <li v-for="i in e.included" :key="i">{{ i }}</li>
        </ul>
      </div>
      <div v-if="e.excluded.length">
        <h2 class="font-heading text-lg mb-2">Not included</h2>
        <ul class="list-disc pl-5 space-y-1 text-sm text-theme-muted">
          <li v-for="i in e.excluded" :key="i">{{ i }}</li>
        </ul>
      </div>
    </section>

    <!-- Who runs this (#194): only facts on file -->
    <section class="mt-8 rounded-ds-xl bg-ds-surface-muted p-4 sm:p-5" aria-labelledby="who-h">
      <h2 id="who-h" class="font-heading text-lg">Who runs this</h2>
      <p class="mt-1">
        <span v-if="e.ownProduct" class="font-semibold">{{ e.partnerName }}</span><NuxtLink v-else :to="`/partners/${e.partnerSlug}${e.draft ? '?preview=1' : ''}`" class="font-semibold underline underline-offset-2">{{ e.partnerName }}</NuxtLink><template v-if="e.partnerType && e.partnerType !== 'other'">, {{ PARTNER_TYPE_LABEL[e.partnerType]?.toLowerCase() }}</template>
      </p>
      <ul v-if="trustLines.length" class="mt-3 space-y-2 text-sm">
        <li v-for="l in trustLines" :key="l.text" class="flex items-start gap-2" :class="l.warn ? 'font-semibold text-ds-danger' : ''">
          <svg v-if="!l.warn" class="mt-0.5 shrink-0" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="var(--ds-lagoon-deep)" /><path d="M4.5 8.2 7 10.5l4.5-5" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
          <svg v-else class="mt-0.5 shrink-0" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="var(--ds-danger)" /><path d="M8 4.2v4.6M8 11.3v.4" stroke="#fff" stroke-width="1.8" stroke-linecap="round" /></svg>
          <span>{{ l.text }}</span>
        </li>
      </ul>
      <!-- Before a water or road stop (#136, D166) -->
      <p v-if="safety" class="mt-4 rounded-ds-l bg-ds-surface p-3 text-sm">
        <strong>{{ safety.title }}.</strong> {{ safety.text }}
      </p>
    </section>

    <!-- Guests who went (#742, D334): only once enough have rated it; words a person has read, no names -->
    <section v-if="e.rating" class="mt-8" aria-labelledby="rated-h">
      <h2 id="rated-h" class="font-heading text-lg">Guests who went</h2>
      <p class="mt-1 text-sm"><b>{{ e.rating.average }} out of 5</b>, from {{ e.rating.count }} ratings. Only someone who booked it and went can rate it.</p>
      <ul v-if="e.rating.words.length" class="mt-3 space-y-2 text-sm">
        <li v-for="(w, i) in e.rating.words" :key="i" class="rounded-ds-l bg-ds-surface-muted p-3">"{{ w }}"</li>
      </ul>
    </section>

    <section class="mt-8" aria-labelledby="when-h">
      <h2 id="when-h" class="font-heading text-lg mb-2">When it runs</h2>
      <ul v-if="runs.length" class="space-y-1 text-sm">
        <li v-for="(r, i) in runs" :key="i">
          <span class="font-semibold">{{ r.text }}</span><template v-if="r.places">, {{ r.places }} places each time</template><template v-if="r.minNights">, at least {{ r.minNights }} nights when you arrive then</template><template v-if="r.dates"> ({{ r.dates }})</template>
        </li>
      </ul>
      <p v-if="e.kind === 'stay_night' && (e.minNights ?? 1) > 1" class="mt-2 text-sm font-semibold">At least {{ e.minNights }} nights.</p>
      <p v-if="!runs.length" class="text-sm">{{ e.partnerName }} confirms the day and time when you ask.</p>
      <p v-if="e.schedule?.closedDates.length" class="mt-2 text-sm text-theme-muted">
        Not running on {{ e.schedule.closedDates.slice(0, 6).map(niceDay).join(', ') }}<template v-if="e.schedule.closedDates.length > 6"> and {{ e.schedule.closedDates.length - 6 }} more days</template>.
      </p>
      <p v-if="soldOut.length" class="mt-2 text-sm">
        <strong>Sold out:</strong> {{ soldOut.slice(0, 6).join(', ') }}<template v-if="soldOut.length > 6"> and {{ soldOut.length - 6 }} more days</template>.
      </p>
      <p v-for="c in e.schedule?.changedDates ?? []" :key="c.date" class="mt-1 text-sm text-theme-muted">{{ niceDay(c.date) }}: {{ c.places }} places only.</p>
    </section>
  </div>
</template>
