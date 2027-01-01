<script setup lang="ts">
import type { GateView } from '../../../../gates/shared/utils/gate'
import { brandStyle } from '../../../../themes/shared/utils/hostBrandStyle'
/**
 * One product's public page, /experiences/<slug> (#26, TRD routes).
 * Published products only; a sys-admin can preview a draft with ?preview=1.
 * Answer-first summary, who runs it, what's included, and the guest price
 * once the pricing engine has set it (never a partner's net rate).
 * Stays also answer at /stays/<slug> (#227): the same page, wider, with the
 * booking box beside it (StayBooking) so a guest can book the stay alone.
 * Photos open as a grid on laptops and a swipe strip on phones (#228).
 */
definePageMeta({ layout: 'guest', auth: false, alias: ['/stays/:slug'], middleware: ['host-brand'] })

interface Experience {
  /** The product's own cancellation terms (D62, D75) */
  ownTerms: Array<{ minDaysBefore: number, refundPercent: number }> | null
  slug: string
  kind: string
  name: string
  description: string | null
  priceBasis: string
  guestPricePesewas: number | null
  /** A stay's weekend and peak nights (#209): the price is then the lowest */
  priceFrom: boolean
  rates: StayRates | null
  included: string[]
  excluded: string[]
  photos: Array<{ src: string, alt: string, credit?: string }>
  /** Places to look around (#137), and how many treasures its trail has (#128) */
  scenes: Array<{ name: string, src: string, alt: string, credit?: string, spread: number }>
  trail: { title: string, count: number, boat: boolean } | null
  meetingPoint: string | null
  /** Its gate, and where Directions goes (#1307) */
  gate?: { view: GateView, path: string } | null
  meetAt?: MapPin | null
  /** Where it happens, for search engines and assistants (#1270) */
  /** The town it is in (#1270) */
  town?: string | null
  lat: number | null
  lng: number | null
  durationMinutes: number | null
  minGuests: number
  maxGuests: number | null
  noticeHours: number
  bookingMode: string
  partnerName: string
  partnerSlug: string
  /** The host's own: its name isn't a link (#750) */
  ownProduct: boolean
  partnerType: string | null
  trust: { triedOn?: string | null, triedIn: string | null, checks?: Array<{ kind: string, line: string, badge: string, until: string, issuer: string | null }>, licence: 'valid' | 'on_file' | 'expired' | null, licenceUntil: string | null, insuranceUntil: string | null, safety?: 'water' | 'road' | null }
  /** From guests who went (#742); null until enough have rated it */
  rating: { average: number, count: number, words: string[] } | null
  draft: boolean
  /** Stays: the fewest nights whatever the arrival day (#215) */
  minNights?: number
  schedule: {
    rules: Array<{ daysOfWeek: number[], startTimes: string[], from: string, until: string | null, places?: number, minNights?: number }>
    closedDates: string[]
    /** Departures nobody can book any more (#734); `times` null when that's the whole day */
    soldOut?: Array<{ date: string, times: string[] | null }>
    changedDates?: Array<{ date: string, places: number }>
  }
}

const route = useRoute()
const directions = useDirections()
const appName = useSiteBrand().name
const query = computed(() => (route.query.preview === '1' ? { preview: '1' } : {}))
const { data: x, error } = await useFetch<Experience>(() => `/api/experiences/${route.params.slug}`, { query })
if (error.value || !x.value) throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })
// /stays/<slug> is for stays only; an experience lives at /experiences/<slug>
if (route.path.startsWith('/stays/') && x.value.kind !== 'stay_night') throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })

/** A public hunt on sale as this product (#1114, #1336): its day, its least number and its tickets lead the page */
const hunt = x.value.kind === 'experience' && !x.value.draft ? await usePublicHunt(x.value.slug) : ref(null)

// The site's own look, or the host's colours, font and corners with the brand add-on on (#142, D304)
const brand = useHostBrand()
useThemeSkin(computed(() => brand.value ? { slug: 'default', tokens: brand.value.tokens, extra: brandStyle(brand.value.tokens) } : null))
const e = computed(() => x.value!)
const seller = useRuntimeConfig().public.sellerName as string
const price = computed(() => unitPriceWords(e.value))
const hours = computed(() => {
  const m = e.value.durationMinutes
  if (!m) return null
  return m % 60 === 0 ? `${m / 60} hours` : `${Math.floor(m / 60)} h ${m % 60} min`
})
/* Its one line of travel, as on its card (#1270, D470): the town, then how far from where they start or are going */
const { to, from } = useTrip()
const plannerRules = await usePlannerRules()
const place = computed(() => e.value.lat != null && e.value.lng != null ? { slug: e.value.slug, town: e.value.town, place: { lat: e.value.lat, lng: e.value.lng } } : null)
/** Only a stay says it, so only a stay asks */
const slugs = () => place.value && e.value.kind === 'stay_night' ? [e.value.slug] : []
/** By the real road from where they start, where a map company is chosen. Around where they are going it is always our own estimate: To is never sent (D470) */
const known = useRoadTimes(from, slugs, () => plannerRules.value.places)
const where = computed(() => isStay.value && place.value ? travelLine(place.value, to.value, from.value, plannerRules.value.road, { from: known.value }) : null)
const about = useApproxPrice()
const photos = computed(() => e.value.photos ?? [])
const credits = computed(() => [...new Set(photos.value.map(p => p.credit).filter(Boolean))].join('; '))
const isStay = computed(() => e.value.kind === 'stay_night')
const guests = computed(() => `${e.value.maxGuests ? `${e.value.minGuests} to ${e.value.maxGuests}` : `From ${e.value.minGuests}`}${e.value.adultsOnly ? ', adults only' : ''}`)

useSeoMeta({
  title: () => `${e.value.name} with ${e.value.partnerName} · ${appName}`,
  description: () => e.value.description || `${e.value.name}, run by ${e.value.partnerName} at Senchi and the Volta.`,
  robots: () => (e.value.draft ? 'noindex, nofollow' : 'index, follow')
})
// Questions and answers from the product's own facts (#50, D96): shown on the page and given to search as a FAQPage
/** The launch terms now, from System → Themes (#659) */
const bookingWords = useBookingWords()
const launchTerms = computed(() => bookingWords.value.launchTerms)
const faqs = computed(() => productFaqs({ ...e.value, launchTerms: launchTerms.value }, seller))
// Never for a draft; the offer only once the pricing engine has set a guest price (#117)
const site = useGeoSite()
useHead(() => ({
  titleTemplate: null,
  // One address per product for search engines, the one the sitemap and JSON-LD use
  link: [{ rel: 'canonical', href: experienceUrl(site, e.value.slug) }],
  script: e.value.draft ? [] : ldScript(experienceLd(site, e.value, faqs.value))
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
      Run by <template v-if="e.ownProduct">{{ e.partnerName }}</template><NuxtLink v-else :to="`/partners/${e.partnerSlug}${e.draft ? '?preview=1' : ''}`" class="underline">{{ e.partnerName }}</NuxtLink>
    </p>
    <h1 class="font-heading text-3xl sm:text-4xl leading-tight mt-1">
      {{ e.name }}
    </h1>
    <p v-if="where" class="mt-1 text-sm font-bold" data-travel>{{ where }}</p>
    <p v-if="e.rating" class="mt-2 text-sm"><a href="#rated-h" class="inline-flex min-h-6 items-center gap-1 underline underline-offset-2"><svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z" fill="var(--ds-sun)" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" /></svg><span><b>{{ e.rating.average }}</b> out of 5, from {{ e.rating.count }} guests who went</span></a></p>
    <p v-if="e.description" class="mt-3 text-lg">
      {{ e.description }}
    </p>

    <HuntOnSale v-if="hunt" class="mt-4 max-w-xl" :hunt="hunt" :slug="e.slug" :name="e.name" :price-pesewas="e.guestPricePesewas" :max-guests="e.maxGuests" @changed="refreshNuxtData(`hunt-sale-${e.slug}`)" />
    <dl v-else class="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
      <div class="rounded-theme bg-theme-surface p-3">
        <dt class="text-theme-muted">Price</dt>
        <dd class="font-semibold">
          {{ price ?? 'Being confirmed' }}
          <span v-if="about(e.guestPricePesewas)" class="block text-[0.8125rem] font-normal text-theme-muted">{{ about(e.guestPricePesewas) }}</span>
        </dd>
      </div>
      <div class="rounded-theme bg-theme-surface p-3">
        <dt class="text-theme-muted">Booking</dt>
        <dd class="font-semibold">{{ bookingModeLabel(e.bookingMode) }}</dd>
      </div>
      <div class="rounded-theme bg-theme-surface p-3">
        <dt class="text-theme-muted">Guests</dt>
        <dd class="font-semibold">{{ guests }}<span v-if="e.cots" class="block text-[0.8125rem] font-normal text-theme-muted">{{ e.cots === 1 ? 'A cot' : `${e.cots} cots` }} if you ask</span></dd>
      </div>
      <div v-if="hours" class="rounded-theme bg-theme-surface p-3">
        <dt class="text-theme-muted">Takes</dt>
        <dd class="font-semibold">{{ hours }}</dd>
      </div>
    </dl>
    <!-- Cancelling (D62, #273): the product's own terms where the partner set them, else the launch terms -->
    <p class="mt-3 text-sm"><b>Cancelling:</b> {{ termsLine(e.ownTerms ?? launchTerms) }}<template v-if="!e.ownTerms"> Your occasion's terms may differ; the Book screen shows yours.</template> Sold by {{ seller }}; {{ e.partnerName }} runs it.</p>

    <!-- What's included, who runs it and when: plain reading, drawn on the server and never hydrated (#248) -->
    <LazyExperienceDetails hydrate-never :experience="e" />

    <!-- Look around first (#137): small cards here; the viewer loads on a tap -->
    <LookAround v-if="e.scenes?.length" :scenes="e.scenes" :label="e.name" />

    <!-- The treasure trail (#128): a link; the camera and place are asked for only on its own page, on a tap -->
    <section v-if="e.trail && !hunt" class="mt-8 rounded-ds-l bg-ds-surface-tint p-4 text-ds-ink" aria-labelledby="trail-h">
      <h2 id="trail-h" class="font-heading text-2xl">{{ e.trail.title }}</h2>
      <p class="mt-1">{{ e.trail.count }} {{ e.trail.count === 1 ? 'story or viewpoint is' : 'stories and viewpoints are' }} hidden along the way. {{ e.trail.boat ? 'Open them on your phone as the boat passes.' : 'Hold up your phone to find them.' }}</p>
      <NuxtLink :to="`/trail/${e.slug}`" class="mt-3 inline-flex min-h-11 items-center rounded-full bg-ds-primary px-5 font-bold text-ds-on-primary">See the trail</NuxtLink>
    </section>

    <!-- Where you meet (#1307, design D): the road and the photo in place of a line of words, once the gate is pinned -->
    <section v-if="e.gate" class="mt-8 max-w-md" aria-labelledby="meet-h">
      <h2 id="meet-h" class="mb-3 font-heading text-2xl">{{ isStay ? 'Finding the gate' : 'Where you meet' }}</h2>
      <GateCard :gate="e.gate.view">
        <a :href="directions(e.meetingPoint ?? e.partnerName, e.gate.view.pin, `${e.partnerName}: the gate`)">Directions<span class="sr-only"> (opens maps)</span></a>
        <NuxtLink v-if="!e.draft" :to="e.gate.path">See the way in</NuxtLink>
      </GateCard>
    </section>
    <p v-else-if="e.meetingPoint" class="mt-6 text-sm">
      <span class="font-semibold">Meeting point:</span> {{ e.meetingPoint }}.
      <a :href="directions(e.meetingPoint, e.meetAt)" target="_blank" rel="noopener" class="font-semibold underline underline-offset-2">Directions<span class="sr-only"> (opens maps)</span></a>
    </p>
    <p v-if="!isStay && !hunt" class="mt-2 text-sm text-theme-muted">
      Book at least {{ e.noticeHours }} hours ahead.
    </p>

    <!-- Questions (#50): answers from this page's facts, drawn on the server and never hydrated -->
    <LazyExperienceQuestions hydrate-never :faqs="faqs" />
    </div>

    <!-- Book the stay on its own, or with things to do (#227); sticky beside the page on laptops -->
    <aside v-if="isStay && !e.draft" class="stay-book mt-8 lg:mt-0" aria-label="Book this stay">
      <ClientOnly>
        <StayBooking :slug="e.slug" :name="e.name" :weekend-nights="e.rates?.weekendNights" />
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
