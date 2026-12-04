<script setup lang="ts">
/**
 * One product's public page, /experiences/<slug> (#26, TRD routes).
 * Published products only; a sys-admin can preview a draft with ?preview=1.
 * Answer-first summary, who runs it, what's included, and the guest price
 * once the pricing engine has set it (never a partner's net rate).
 * Stays also answer at /stays/<slug> (#227): the same page, wider, with the
 * booking box beside it (StayBooking) so a guest can book the stay alone.
 * Photos open as a grid on laptops and a swipe strip on phones (#228).
 */
definePageMeta({ layout: 'guest', auth: false, alias: ['/stays/:slug'] })

interface Experience {
  slug: string
  kind: string
  name: string
  description: string | null
  priceBasis: string
  guestPricePesewas: number | null
  included: string[]
  excluded: string[]
  photos: Array<{ src: string, alt: string, credit?: string }>
  meetingPoint: string | null
  durationMinutes: number | null
  minGuests: number
  maxGuests: number | null
  noticeHours: number
  bookingMode: string
  partnerName: string
  partnerSlug: string
  partnerType: string | null
  trust: { triedIn: string | null, licence: 'valid' | 'on_file' | 'expired' | null, licenceUntil: string | null, insuranceUntil: string | null }
  draft: boolean
  /** Stays: the fewest nights whatever the arrival day (#215) */
  minNights?: number
  schedule: {
    rules: Array<{ daysOfWeek: number[], startTimes: string[], from: string, until: string | null, places?: number, minNights?: number }>
    closedDates: string[]
    changedDates?: Array<{ date: string, places: number }>
  }
}

const route = useRoute()
const appName = useRuntimeConfig().public.appName || 'Senchi Experiences'
const query = computed(() => (route.query.preview === '1' ? { preview: '1' } : {}))
const { data: x, error } = await useFetch<Experience>(() => `/api/experiences/${route.params.slug}`, { query })
if (error.value || !x.value) throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })
// /stays/<slug> is for stays only; an experience lives at /experiences/<slug>
if (route.path.startsWith('/stays/') && x.value.kind !== 'stay_night') throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })

useThemeSkin(null)
const e = computed(() => x.value!)
const price = computed(() => formatCedis(e.value.guestPricePesewas))
const hours = computed(() => {
  const m = e.value.durationMinutes
  if (!m) return null
  return m % 60 === 0 ? `${m / 60} hours` : `${Math.floor(m / 60)} h ${m % 60} min`
})
const today = new Date().toISOString().slice(0, 10)
const niceDay = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
/** When it runs (#179): days and times always; places only if the partner shows them */
const runs = computed(() => (e.value.schedule?.rules ?? []).map(r => ({
  text: whenItRuns(r),
  places: r.places,
  dates: [r.from > today ? `from ${niceDay(r.from)}` : '', r.until ? `until ${niceDay(r.until)}` : ''].filter(Boolean).join(' ')
})))
const about = useApproxPrice()
const photos = computed(() => e.value.photos ?? [])
/** Who runs this (#194): one line per fact on file; the guide speaks as "I" */
const trustLines = computed(() => {
  const t = e.value.trust
  if (!t) return []
  const out: Array<{ text: string, warn?: boolean }> = []
  if (t.triedIn) out.push({ text: `I tried it in person in ${monthYear(t.triedIn)}.` })
  if (t.licence === 'valid' && t.licenceUntil) out.push({ text: `Their operator's licence is on file, valid until ${monthYear(t.licenceUntil)}.` })
  if (t.licence === 'on_file') out.push({ text: 'Their operator\'s licence is on file.' })
  if (t.licence === 'expired') out.push({ text: 'The licence I have on file has run out. I\'m checking the renewal and will confirm it before you pay.', warn: true })
  if (t.insuranceUntil) out.push({ text: `They're insured until ${monthYear(t.insuranceUntil)}.` })
  return out
})
const credits = computed(() => [...new Set(photos.value.map(p => p.credit).filter(Boolean))].join('; '))
const isStay = computed(() => e.value.kind === 'stay_night')
const guests = computed(() => e.value.maxGuests ? `${e.value.minGuests} to ${e.value.maxGuests}` : `From ${e.value.minGuests}`)

useSeoMeta({
  title: () => `${e.value.name} with ${e.value.partnerName} · ${appName}`,
  description: () => e.value.description || `${e.value.name}, run by ${e.value.partnerName} at Senchi and the Volta.`,
  robots: () => (e.value.draft ? 'noindex, nofollow' : 'index, follow')
})
// Never for a draft; the offer only once the pricing engine has set a guest price (#117)
const site = useGeoSite()
useHead(() => ({
  titleTemplate: null,
  // One address per product for search engines, the one the sitemap and JSON-LD use
  link: [{ rel: 'canonical', href: experienceUrl(site, e.value.slug) }],
  script: e.value.draft ? [] : ldScript(experienceLd(site, e.value))
}))
</script>

<template>
  <article v-if="x" class="mx-auto px-4 pt-6" :class="isStay ? 'max-w-6xl' : 'max-w-4xl'">
    <p v-if="e.draft" class="mb-4 rounded-ds-m border border-ds-line bg-ds-surface-muted px-4 py-3 text-sm text-ds-ink">
      <strong>Draft preview.</strong> Only sys-admins see this page until the product is published.
    </p>

    <!-- Save it (#229): the heart, above the photos as on the cards -->
    <div v-if="!e.draft" class="-mr-3 mb-1 flex justify-end">
      <SaveHeart :slug="e.slug" :name="e.name" variant="plain" />
    </div>

    <!-- Photos (#193, #228): a grid on laptops, a swipe strip on phones, full screen on tap -->
    <div v-if="photos.length" class="mb-6">
      <PhotoGallery :photos="photos" :label="e.name" variant="listing" />
      <p v-if="credits" class="mt-1.5 text-[0.8125rem] text-theme-muted">Photos: {{ credits }}</p>
    </div>

    <div :class="isStay ? 'stay-cols' : ''">
    <div class="min-w-0">
    <p class="text-sm text-theme-muted">
      Run by <NuxtLink :to="`/partners/${e.partnerSlug}${e.draft ? '?preview=1' : ''}`" class="underline">{{ e.partnerName }}</NuxtLink>
    </p>
    <h1 class="font-heading text-3xl sm:text-4xl leading-tight mt-1">
      {{ e.name }}
    </h1>
    <p v-if="e.description" class="mt-3 text-lg">
      {{ e.description }}
    </p>

    <dl class="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
      <div class="rounded-theme bg-theme-surface p-3">
        <dt class="text-theme-muted">Price</dt>
        <dd class="font-semibold">
          {{ price ? `${price} ${priceBasisLabel(e.priceBasis)}` : 'Being confirmed' }}
          <span v-if="about(e.guestPricePesewas)" class="block text-[0.8125rem] font-normal text-theme-muted">{{ about(e.guestPricePesewas) }}</span>
        </dd>
      </div>
      <div class="rounded-theme bg-theme-surface p-3">
        <dt class="text-theme-muted">Booking</dt>
        <dd class="font-semibold">{{ bookingModeLabel(e.bookingMode) }}</dd>
      </div>
      <div class="rounded-theme bg-theme-surface p-3">
        <dt class="text-theme-muted">Guests</dt>
        <dd class="font-semibold">{{ guests }}</dd>
      </div>
      <div v-if="hours" class="rounded-theme bg-theme-surface p-3">
        <dt class="text-theme-muted">Takes</dt>
        <dd class="font-semibold">{{ hours }}</dd>
      </div>
    </dl>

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
        <NuxtLink :to="`/partners/${e.partnerSlug}${e.draft ? '?preview=1' : ''}`" class="font-semibold underline underline-offset-2">{{ e.partnerName }}</NuxtLink><template v-if="e.partnerType && e.partnerType !== 'other'">, {{ PARTNER_TYPE_LABEL[e.partnerType]?.toLowerCase() }}</template>
      </p>
      <ul v-if="trustLines.length" class="mt-3 space-y-2 text-sm">
        <li v-for="l in trustLines" :key="l.text" class="flex items-start gap-2" :class="l.warn ? 'font-semibold text-ds-danger' : ''">
          <svg v-if="!l.warn" class="mt-0.5 shrink-0" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="var(--ds-lagoon-deep)" /><path d="M4.5 8.2 7 10.5l4.5-5" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
          <svg v-else class="mt-0.5 shrink-0" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="var(--ds-danger)" /><path d="M8 4.2v4.6M8 11.3v.4" stroke="#fff" stroke-width="1.8" stroke-linecap="round" /></svg>
          <span>{{ l.text }}</span>
        </li>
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
      <p v-else class="text-sm">{{ e.partnerName }} confirms the day and time when you ask.</p>
      <p v-if="e.schedule?.closedDates.length" class="mt-2 text-sm text-theme-muted">
        Not running on {{ e.schedule.closedDates.slice(0, 6).map(niceDay).join(', ') }}<template v-if="e.schedule.closedDates.length > 6"> and {{ e.schedule.closedDates.length - 6 }} more days</template>.
      </p>
      <p v-for="c in e.schedule?.changedDates ?? []" :key="c.date" class="mt-1 text-sm text-theme-muted">{{ niceDay(c.date) }}: {{ c.places }} places only.</p>
    </section>


    <p v-if="e.meetingPoint" class="mt-6 text-sm">
      <span class="font-semibold">Meeting point:</span> {{ e.meetingPoint }}.
      <a :href="mapsLink(e.meetingPoint)" target="_blank" rel="noopener" class="font-semibold underline underline-offset-2">Directions<span class="sr-only"> (opens maps)</span></a>
    </p>
    <p v-if="!isStay" class="mt-2 text-sm text-theme-muted">
      Book at least {{ e.noticeHours }} hours ahead.
    </p>
    </div>

    <!-- Book the stay on its own, or with things to do (#227); sticky beside the page on laptops -->
    <aside v-if="isStay && !e.draft" class="stay-book mt-8 lg:mt-0" aria-label="Book this stay">
      <ClientOnly>
        <StayBooking :slug="e.slug" :name="e.name" />
        <template #fallback>
          <p class="text-sm text-ds-ink-muted">Checking those nights…</p>
        </template>
      </ClientOnly>
    </aside>
    </div>
  </article>
</template>

<style scoped>
@media (min-width: 1024px) {
  .stay-cols { display: grid; grid-template-columns: minmax(0, 1fr) 24rem; gap: 3rem; align-items: start; }
  .stay-book { position: sticky; top: 5rem; }
}
</style>
