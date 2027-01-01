<script setup lang="ts">
/**
 * An occasion's guest page at its short address, e.g. /lake-day-out (#26,
 * D30), v2 in Direction C (#112, D36): a postcard hero in the occasion's own
 * look that settles in once, an answer-first summary, the day as a stack of
 * tickets naming who runs each stop, a per-person total only when every
 * stop is priced per person, then group size, paying and cancelling, and
 * questions. Quiet occasions (the funeral weekend) get no motion, tilt or
 * confetti. The hero is a photo that drifts slowly, with See it move when
 * there's a clip, or the drawn postcard (#113). Interest-list themes, and every theme until booking opens, show
 * the "tell me when" sign-up. Server-rendered.
 */
// The occasion's look stays on top of a host's brand (the design system's Surfaces): only the header changes (#142)
definePageMeta({ layout: 'guest', auth: false, middleware: ['host-brand'] })

interface ThemePage {
  slug: string
  name: string
  status: 'bookable' | 'interest'
  bookingMode: string | null
  groupSize: { min: number, max: number, aboveMaxBy?: string } | null
  /** The host prices a bigger group first (#674) */
  quoteAboveGuests?: number
  bundle: {
    product: string
    label: string
    booking?: string
    kind: string | null
    partnerName: string | null
    partnerSlug: string | null
    ownProduct: boolean
    guestPricePesewas: number | null
    priceBasis: string | null
    durationMinutes: number | null
    photo?: { src: string, alt: string, credit?: string } | null
  }[]
  policy: { name: string, depositPercent: number, wording: Record<string, string> } | null
  tokens: ThemeTokens
  media?: ThemeMedia
  content: {
    tagline?: string
    summary?: string
    intro?: string
    faqs?: { q: string, a: string }[]
    seo?: { title?: string, description?: string }
    interest?: { cta?: string, consentText?: string }
  }
  /** The server's signature over the sign-up sentence shown (#493, D174) */
  consentToken?: string | null
}

const route = useRoute()
const slug = computed(() => occasionAt(String(route.params.theme)))
const config = useRuntimeConfig().public
const appName = useSiteBrand().name

// System → Themes opens /<slug>?preview=draft to see unpublished edits (#124): a sys-admin-only API, never indexed
const draftPreview = route.query.preview === 'draft'
const { data: theme, error } = await useFetch<ThemePage>(() => draftPreview ? `/api/admin/themes/${slug.value}/page` : `/api/themes/${slug.value}`)
if (draftPreview) useSeoMeta({ robots: 'noindex, nofollow' })
if (error.value || !theme.value) {
  throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })
}

useThemeSkin(computed(() => theme.value ? { slug: theme.value.slug, tokens: theme.value.tokens } : null))

const t = computed(() => theme.value!)
/** "Tell me in your own words" opens the box in place (#183) */
const talking = ref(false)
/** An occasion with a stay is a trip, not a day (#174) */
const isTrip = computed(() => t.value.bundle.some(b => b.kind === 'stay_night'))
const isInterest = computed(() => t.value.status === 'interest')
const takesSignups = computed(() => isInterest.value || !config.bookingOpen)
const withFriends = route.query.together === '1'
/** The planner, starting as a chat; from Home's "Going with friends?" (#1131) the wish to plan together goes along */
const planLink = computed(() => `${planPath(t.value.slug)}?chat=1${withFriends ? '&together=1' : ''}`)
const faqs = computed(() => t.value.content.faqs ?? [])

const quiet = computed(() => isQuiet(t.value.slug))

/* The hero (#113): a photo that drifts, with See it move when there's a clip, or the drawn
   postcard when there's no photo or the guest is light on data (decided on the server) */
const prefs = useGuestPrefs()
const media = computed(() => t.value.media ?? NO_MEDIA)
const mode = computed(() => heroMode(media.value, { light: prefs.light.value, quiet: quiet.value }))
// A photo that can't load (no signal, a broken link) gives way to the drawn postcard
const photoFailed = ref(false)
const heroImg = ref<HTMLImageElement | null>(null)
const heroPhoto = computed(() => mode.value === 'drawn' || photoFailed.value ? null : media.value.photo)
onMounted(() => {
  // It may have failed before the page's script arrived, when no listener was there to hear it
  const img = heroImg.value
  if (img?.complete && !img.naturalWidth) photoFailed.value = true
})
const clipOn = ref(false)
// Arriving from its postcard with page transitions, the card grows into this hero, so it doesn't settle in as well
const nuxtApp = useNuxtApp()
const morphed = import.meta.client && !nuxtApp.isHydrating && useMorphSlug().value === slug.value && !isQuiet(slug.value) && 'startViewTransition' in document && !lessMotionNow()
const total = computed(() => perPersonTotal(t.value.bundle))
const signupCta = computed(() => isInterest.value ? (t.value.content.interest?.cta || 'Tell me when it opens') : 'Tell me when booking opens')
const signupConsent = computed(() => isInterest.value ? t.value.content.interest?.consentText : undefined)

const title = computed(() => t.value.content.seo?.title || `${t.value.name} · ${appName}`)
const description = computed(() => t.value.content.seo?.description || t.value.content.summary || '')
useSeoMeta({
  title,
  description,
  ogTitle: title,
  ogDescription: description,
  ogType: 'website'
})
// The occasion as a trip, with its questions and answers, for search and AI assistants (#117)
const site = useGeoSite()
// The occasion's own address, without anything the visitor added to it (#96)
const shareUrl = () => `${location.origin}${occasionPath(t.value.slug)}`
useHead(() => ({
  titleTemplate: null,
  // The hero photo is the first thing drawn: open its host's connection early (#113)
  link: [{ rel: 'canonical', href: themeUrl(site, t.value.slug) }, ...(heroPhoto.value && /^https:/.test(heroPhoto.value.src) ? [{ rel: 'preconnect' as const, href: new URL(heroPhoto.value.src).origin }] : [])],
  // The day's stops as its itinerary (#50); a stop with a partner shown is published and has its own page
  // A draft preview carries no structured data (code/22, code/24)
  script: draftPreview ? [] : ldScript(themeLd(site, { slug: t.value.slug, name: t.value.name, tagline: t.value.content.tagline ?? null, summary: t.value.content.summary ?? null, faqs: faqs.value }, t.value.bundle.map(b => ({ slug: b.product, name: b.label, published: !!b.partnerSlug }))))
}))

/* The lake answers a tap (#360, D297): the ring opens where the finger was, except on See it move */
const ring = ref<{ x: number, y: number, n: number } | null>(null)
function tapWater(e: MouseEvent) {
  // An occasion set to Still in System → Themes stays still
  if (!rippleOnTap(t.value.slug) || motionOf(t.value.slug, t.value.tokens) === 'still' || (e.target as Element).closest('button')) return
  const card = e.currentTarget as HTMLElement
  // The card is tilted a degree, so this can be a few pixels out
  ring.value = { x: e.clientX - card.getBoundingClientRect().left, y: e.clientY - card.getBoundingClientRect().top, n: (ring.value?.n ?? 0) + 1 }
}
</script>

<template>
  <article v-if="theme" class="mx-auto max-w-3xl px-4">
    <p v-if="draftPreview" class="mt-3 rounded-ds-m border border-ds-line bg-ds-surface-muted px-4 py-3 text-sm text-ds-ink">
      <strong>Draft preview.</strong> Only sys-admins see these edits until they're published in System → Themes.
    </p>
    <div class="flex items-center justify-between gap-3 pt-3">
      <nav class="text-sm text-theme-muted" aria-label="Breadcrumb">
        <NuxtLink :to="withFriends ? '/?together=1#occasions' : '/'" class="hover:text-theme-ink">Occasions</NuxtLink>
        <span aria-hidden="true"> / </span>
        <span>{{ t.name }}</span>
      </nav>
      <!-- Send the occasion to someone (#96) -->
      <ShareButton :title="t.name" :text="t.content.tagline ?? ''" :url="shareUrl" />
    </div>

    <header class="pt-6">
      <!-- Shares its name with the home page's postcard, so the card grows into it (#113) -->
      <div class="postcard" :class="{ 'is-quiet': quiet, 'has-photo': heroPhoto, 'no-settle': morphed }" :style="{ 'view-transition-name': quiet ? 'none' : `oc-${t.slug}` }" @click="tapWater">
        <template v-if="heroPhoto">
          <img
            ref="heroImg"
            class="hero-photo"
            :class="{ drift: !quiet && !clipOn }"
            :src="photoSrc(heroPhoto.src, 960)"
            :srcset="photoSrcset(heroPhoto.src, [480, 768, 960, 1280]) ?? undefined"
            sizes="(min-width: 768px) 46rem, 100vw"
            :alt="heroPhoto.alt"
            width="1280"
            height="720"
            fetchpriority="high"
            decoding="async"
            @error="photoFailed = true"
          >
          <!-- Loads only when tapped, never plays by itself (PRD: no autoplay video) -->
          <LazyHeroClip v-if="clipOn && media.clip" :src="media.clip.src" :seconds="media.clip.seconds" @stop="clipOn = false" />
          <span class="scrim" aria-hidden="true" />
          <button v-if="mode === 'clip'" type="button" class="see-it m-press" :aria-pressed="clipOn" @click="clipOn = !clipOn">
            <svg v-if="clipOn" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
            <svg v-else width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5l12 7-12 7z" /></svg>
            {{ clipOn ? 'Pause' : 'See it move' }}
          </button>
        </template>
        <svg v-else-if="!quiet" class="pointer-events-none absolute right-5 top-5" width="110" height="80" viewBox="0 0 110 80" aria-hidden="true">
          <circle cx="20" cy="16" r="6" fill="var(--ds-sun)" /><rect x="56" y="6" width="12" height="12" rx="3" fill="currentColor" opacity=".55" transform="rotate(25 62 12)" /><circle cx="94" cy="30" r="9" fill="var(--ds-sun)" opacity=".8" /><path d="M60 60l14-10 6 16z" fill="currentColor" opacity=".4" />
        </svg>
        <!-- Rings where the lake was tapped (#360): decoration only, nothing to press -->
        <i v-if="ring" :key="ring.n" class="water" :style="{ left: `${ring.x}px`, top: `${ring.y}px` }" aria-hidden="true" @animationend.self="ring = null" />
        <p v-if="isInterest" class="relative" :class="heroPhoto ? 'soon-chip' : 'text-sm font-semibold opacity-90'">
          Coming soon
        </p>
        <h1 class="relative mt-auto font-heading text-[2.375rem] font-extrabold leading-[1.04] tracking-[-0.03em] sm:text-6xl">
          {{ t.name }}
        </h1>
        <p v-if="t.content.tagline" class="relative mt-3 max-w-xl text-lg opacity-95 sm:text-xl">
          {{ t.content.tagline }}
        </p>
      </div>
      <p v-if="t.content.summary" class="mt-6 text-base leading-relaxed sm:text-lg">
        {{ t.content.summary }}
      </p>
      <p v-if="total" class="mt-4">
        <span class="font-heading text-2xl font-extrabold tracking-[-0.02em]">{{ formatCedis(total) }}</span>
        <span class="text-theme-muted"> a person for the whole day, fees included</span>
      </p>
      <NuxtLink v-if="!isInterest && t.bundle.length && takesSignups" :to="planLink" class="plan-link mt-4">
        <span class="font-bold">Plan your {{ isTrip ? 'trip' : 'day' }}</span>
        <span class="text-sm text-theme-muted">{{ isTrip ? "Pick your dates and your group, and I'll lay out the trip and the price." : "Pick a date and your group, and I'll lay out the day and the price." }}</span>
      </NuxtLink>
      <!-- Keep or skip (#111): start from my plan, or build your own from the ideas -->
      <NuxtLink v-if="!isInterest && t.bundle.length && takesSignups" :to="`${planPath(t.slug)}/ideas${withFriends ? '?together=1' : ''}`" class="mt-2 inline-block text-sm font-semibold underline underline-offset-2">Or build your own from ideas</NuxtLink>
    </header>

    <section class="mt-8" aria-labelledby="signup-h">
      <template v-if="takesSignups">
        <h2 id="signup-h" class="font-heading text-xl font-bold mb-1">
          {{ isInterest ? 'Hear when it opens' : `Booking opens in ${config.bookingOpensText}` }}
        </h2>
        <p class="text-sm text-theme-muted mb-3">
          {{ isInterest ? 'Leave a WhatsApp number or email and I\'ll message you once.' : 'Join the list and I\'ll message you when you can book.' }}
        </p>
        <!-- Hydrated normally: a form typed into before hydration would show text its model never saw (#239) -->
        <InterestSignup :theme-slug="t.slug" :theme-name="t.name" :cta="signupCta" :consent-text="signupConsent" :consent-token="t.consentToken ?? undefined" />
      </template>
      <template v-else>
        <h2 id="signup-h" class="sr-only">
          Plan this {{ isTrip ? 'trip' : 'day' }}
        </h2>
        <!-- A plain link styled as Nuxt UI's xl button: no component code or Nuxt UI styles on the occasion page (#239, #243) -->
        <NuxtLink :to="planLink" class="flex w-full items-center justify-center gap-2 rounded-md bg-(--ui-primary) px-3 py-2 text-base font-medium text-white hover:bg-(--ui-primary)/75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ui-primary)">{{ isTrip ? 'Plan this trip' : 'Plan this day' }}</NuxtLink>
        <p class="mt-3 text-center text-sm"><NuxtLink :to="`${planPath(t.slug)}/ideas${withFriends ? '?together=1' : ''}`" class="font-semibold underline underline-offset-2">Or build your own from ideas</NuxtLink></p>
      </template>
    </section>

    <p v-if="t.content.intro" class="mt-8 text-base leading-relaxed">
      {{ t.content.intro }}
    </p>

    <!-- The day, group size, paying and cancelling, questions: plain reading, so it is drawn on
         the server and never hydrated (#248). Links still work as links; the questions open natively -->
    <LazyThemeDetails hydrate-never :theme="t" :quiet="quiet" :is-interest="isInterest" />

    <section class="mt-10 rounded-ds-l bg-theme-surface p-5" aria-labelledby="talk-h">
      <h2 id="talk-h" class="font-heading text-lg font-bold">
        {{ quiet ? 'Need something different?' : 'Not quite right?' }}
      </h2>
      <p class="mt-1 text-sm text-theme-muted">
        Tell me what you have in mind and I'll suggest what fits.
      </p>
      <!-- The box opens right here; it never sends the guest away to ask (#183) -->
      <button v-if="!talking" type="button" class="mt-3 inline-block text-sm font-bold text-theme-accent underline underline-offset-4" @click="talking = true">
        Tell me in your own words
      </button>
      <TellMe v-else input-id="tell-me-here" class="mt-4" autofocus :exclude="t.slug" :together="withFriends" placeholder="What would make it right?" />
    </section>
  </article>
</template>

<style scoped>
.plan-link { display: flex; flex-direction: column; gap: 2px; padding: 0.875rem 1rem; border: 2px dashed var(--theme-accent); border-radius: var(--ds-radius-l); color: var(--theme-ink); }
.plan-link:hover { background: var(--ds-surface-muted); }
.postcard {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 15rem;
  padding: 1.5rem;
  overflow: hidden;
  border-radius: var(--ds-radius-xl);
  background: var(--theme-accent);
  color: var(--theme-accent-ink);
  transform: rotate(-1deg);
  /* Settles in the occasion's way (#113): its mood's time, ease, rise and tilt */
  animation: settle var(--m-dur) var(--m-ease) both;
}
.postcard.is-quiet {
  transform: none;
  animation: none;
  border-radius: var(--theme-radius);
}
.postcard.no-settle { animation: none; }
/* With a photo (#113): the photo fills the card, a scrim keeps the words readable */
.postcard.has-photo { color: #fff; min-height: 17rem; }
.hero-photo, .scrim { position: absolute; inset: 0; width: 100%; height: 100%; }
.hero-photo { object-fit: cover; background: var(--theme-accent); }
.hero-photo.drift { animation: drift 18s ease-in-out infinite alternate; }
.scrim { background: linear-gradient(to top, rgb(0 0 0 / 0.78) 0%, rgb(0 0 0 / 0.5) 45%, rgb(0 0 0 / 0.2) 100%); }
/* On a photo, Coming soon sits in a solid chip so it reads whatever the photo is */
.soon-chip { align-self: flex-start; padding: 3px 10px; border-radius: var(--ds-radius-pill); background: rgb(255 255 255 / 0.94); color: var(--ds-ink); font-size: 0.8125rem; font-weight: 700; }
.see-it {
  position: absolute; right: 0.875rem; top: 0.875rem; z-index: 1;
  display: inline-flex; align-items: center; gap: 0.375rem; min-height: 44px; padding: 0 0.875rem;
  border-radius: var(--ds-radius-pill); background: #fff; color: var(--ds-ink); font-size: 0.875rem; font-weight: 700;
}
.water, .water::after { position: absolute; width: 90px; height: 90px; border: 3px solid currentColor; border-radius: 999px; pointer-events: none; animation: water 1100ms ease-out both; }
.water { margin: -45px 0 0 -45px; }
.water::after { content: ''; inset: -3px; animation-delay: 160ms; }
@keyframes water {
  from { opacity: .8; transform: scale(.15); }
  to { opacity: 0; transform: scale(2.4); }
}
@keyframes drift {
  from { transform: scale(1) translate(0, 0); }
  to { transform: scale(1.06) translate(-2%, -1.5%); }
}
@keyframes settle {
  from { opacity: 0; transform: rotate(var(--m-tilt)) translateY(var(--m-rise)); }
  to { opacity: 1; transform: rotate(-1deg); }
}
@media (prefers-reduced-motion: reduce) {
  .postcard, .hero-photo.drift { animation: none; }
  .water { display: none; }
}
:global(html[data-less-motion] .water) { display: none; }
</style>
