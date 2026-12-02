<script setup lang="ts">
/**
 * One product's public page, /experiences/<slug> (#26, TRD routes).
 * Published products only; a sys-admin can preview a draft with ?preview=1.
 * Answer-first summary, who runs it, what's included, and the guest price
 * once the pricing engine has set it (never a partner's net rate).
 */
definePageMeta({ layout: 'guest', auth: false })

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
  draft: boolean
  schedule: {
    rules: Array<{ daysOfWeek: number[], startTimes: string[], from: string, until: string | null, places?: number }>
    closedDates: string[]
    changedDates?: Array<{ date: string, places: number }>
  }
}

const route = useRoute()
const appName = useRuntimeConfig().public.appName || 'Senchi Experiences'
const query = computed(() => (route.query.preview === '1' ? { preview: '1' } : {}))
const { data: x, error } = await useFetch<Experience>(() => `/api/experiences/${route.params.slug}`, { query })
if (error.value || !x.value) throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })

useThemeSkin(null)
const e = computed(() => x.value!)
const price = computed(() => formatCedis(e.value.guestPricePesewas))
const hours = computed(() => {
  const m = e.value.durationMinutes
  if (!m) return null
  return m % 60 === 0 ? `${m / 60} hours` : `${Math.floor(m / 60)} h ${m % 60} min`
})
const today = new Date().toISOString().slice(0, 10)
const niceDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
/** When it runs (#179): days and times always; places only if the partner shows them */
const runs = computed(() => (e.value.schedule?.rules ?? []).map(r => ({
  text: whenItRuns(r),
  places: r.places,
  dates: [r.from > today ? `from ${niceDay(r.from)}` : '', r.until ? `until ${niceDay(r.until)}` : ''].filter(Boolean).join(' ')
})))
const about = useApproxPrice()
const photos = computed(() => e.value.photos ?? [])
const credits = computed(() => [...new Set(photos.value.map(p => p.credit).filter(Boolean))].join('; '))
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
  script: e.value.draft ? [] : ldScript(experienceLd(site, e.value))
}))
</script>

<template>
  <article v-if="x" class="mx-auto max-w-3xl px-4 pt-6">
    <UAlert v-if="e.draft" color="warning" variant="subtle" class="mb-4" title="Draft preview" description="Only sys-admins see this page until the product is published." />

    <!-- Photos (#193): the cover, then the rest in a row -->
    <figure v-if="photos.length" class="mb-6">
      <div class="aspect-[16/10] overflow-hidden rounded-ds-xl bg-ds-surface-muted">
        <ProductPhoto :photo="photos[0]" sizes="(min-width: 768px) 46rem, 100vw" eager />
      </div>
      <ul v-if="photos.length > 1" class="mt-2 flex gap-2 overflow-x-auto" aria-label="More photos">
        <li v-for="p in photos.slice(1)" :key="p.src" class="aspect-[3/2] w-36 shrink-0 overflow-hidden rounded-ds-m bg-ds-surface-muted">
          <ProductPhoto :photo="p" sizes="9rem" />
        </li>
      </ul>
      <figcaption v-if="credits" class="mt-1.5 text-[0.8125rem] text-theme-muted">Photos: {{ credits }}</figcaption>
    </figure>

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

    <section class="mt-8" aria-labelledby="when-h">
      <h2 id="when-h" class="font-heading text-lg mb-2">When it runs</h2>
      <ul v-if="runs.length" class="space-y-1 text-sm">
        <li v-for="(r, i) in runs" :key="i">
          <span class="font-semibold">{{ r.text }}</span><template v-if="r.places">, {{ r.places }} places each time</template><template v-if="r.dates"> ({{ r.dates }})</template>
        </li>
      </ul>
      <p v-else class="text-sm">{{ e.partnerName }} confirms the day and time when you ask.</p>
      <p v-if="e.schedule?.closedDates.length" class="mt-2 text-sm text-theme-muted">
        Not running on {{ e.schedule.closedDates.slice(0, 6).map(niceDay).join(', ') }}<template v-if="e.schedule.closedDates.length > 6"> and {{ e.schedule.closedDates.length - 6 }} more days</template>.
      </p>
      <p v-for="c in e.schedule?.changedDates ?? []" :key="c.date" class="mt-1 text-sm text-theme-muted">{{ niceDay(c.date) }}: {{ c.places }} places only.</p>
    </section>


    <p v-if="e.meetingPoint" class="mt-6 text-sm">
      <span class="font-semibold">Meeting point:</span> {{ e.meetingPoint }}
    </p>
    <p class="mt-2 text-sm text-theme-muted">
      Book at least {{ e.noticeHours }} hours ahead.
    </p>
  </article>
</template>
