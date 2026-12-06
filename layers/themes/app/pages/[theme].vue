<script setup lang="ts">
/**
 * An occasion's guest page at its short address, e.g. /lake-day-out (#26,
 * D30), v2 in Direction C (#112, D36): a postcard hero in the occasion's own
 * look that settles in once, an answer-first summary, the day as a stack of
 * tickets naming who runs each stop, a per-person total only when every
 * stop is priced per person, then group size, paying and cancelling, and
 * questions. Quiet occasions (the funeral weekend) get no motion, tilt or
 * confetti. Interest-list themes, and every theme until booking opens, show
 * the "tell me when" sign-up. Server-rendered.
 */
definePageMeta({ layout: 'guest', auth: false })

interface ThemePage {
  slug: string
  name: string
  status: 'bookable' | 'interest'
  bookingMode: string | null
  groupSize: { min: number, max: number, aboveMaxBy?: string } | null
  bundle: {
    product: string
    label: string
    booking?: string
    kind: string | null
    partnerName: string | null
    partnerSlug: string | null
    guestPricePesewas: number | null
    priceBasis: string | null
    durationMinutes: number | null
    photo?: { src: string, alt: string, credit?: string } | null
  }[]
  policy: { name: string, depositPercent: number, wording: Record<string, string> } | null
  tokens: ThemeTokens
  content: {
    tagline?: string
    summary?: string
    intro?: string
    faqs?: { q: string, a: string }[]
    seo?: { title?: string, description?: string }
    interest?: { cta?: string, consentText?: string }
  }
}

const route = useRoute()
const slug = computed(() => String(route.params.theme))
const config = useRuntimeConfig().public
const appName = config.appName || 'Senchi Experiences'

const { data: theme, error } = await useFetch<ThemePage>(() => `/api/themes/${slug.value}`)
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
const faqs = computed(() => t.value.content.faqs ?? [])

const quiet = computed(() => isQuiet(t.value.slug))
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
const shareUrl = () => `${location.origin}/${t.value.slug}`
useHead(() => ({
  titleTemplate: null,
  script: ldScript(themeLd(site, { slug: t.value.slug, name: t.value.name, tagline: t.value.content.tagline ?? null, summary: t.value.content.summary ?? null, faqs: faqs.value }))
}))
</script>

<template>
  <article v-if="theme" class="mx-auto max-w-3xl px-4">
    <div class="flex items-center justify-between gap-3 pt-3">
      <nav class="text-sm text-theme-muted" aria-label="Breadcrumb">
        <NuxtLink to="/" class="hover:text-theme-ink">Occasions</NuxtLink>
        <span aria-hidden="true"> / </span>
        <span>{{ t.name }}</span>
      </nav>
      <!-- Send the occasion to someone (#96) -->
      <ShareButton :title="t.name" :text="t.content.tagline ?? ''" :url="shareUrl" />
    </div>

    <header class="pt-6">
      <div class="postcard" :class="{ 'is-quiet': quiet }">
        <svg v-if="!quiet" class="pointer-events-none absolute right-5 top-5" width="110" height="80" viewBox="0 0 110 80" aria-hidden="true">
          <circle cx="20" cy="16" r="6" fill="var(--ds-sun)" /><rect x="56" y="6" width="12" height="12" rx="3" fill="currentColor" opacity=".55" transform="rotate(25 62 12)" /><circle cx="94" cy="30" r="9" fill="var(--ds-sun)" opacity=".8" /><path d="M60 60l14-10 6 16z" fill="currentColor" opacity=".4" />
        </svg>
        <p v-if="isInterest" class="text-sm font-semibold opacity-90">
          Coming soon
        </p>
        <h1 class="mt-auto font-heading text-[2.375rem] font-extrabold leading-[1.04] tracking-[-0.03em] sm:text-6xl">
          {{ t.name }}
        </h1>
        <p v-if="t.content.tagline" class="mt-3 max-w-xl text-lg opacity-95 sm:text-xl">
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
      <NuxtLink v-if="!isInterest && t.bundle.length && takesSignups" :to="`/plan/${t.slug}?chat=1`" class="plan-link mt-4">
        <span class="font-bold">Plan your {{ isTrip ? 'trip' : 'day' }}</span>
        <span class="text-sm text-theme-muted">{{ isTrip ? "Pick your dates and your group, and I'll lay out the trip and the price." : "Pick a date and your group, and I'll lay out the day and the price." }}</span>
      </NuxtLink>
      <!-- Keep or skip (#111): start from my plan, or build your own from the ideas -->
      <NuxtLink v-if="!isInterest && t.bundle.length && takesSignups" :to="`/plan/${t.slug}/ideas`" class="mt-2 inline-block text-sm font-semibold underline underline-offset-2">Or build your own from ideas</NuxtLink>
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
        <InterestSignup :theme-slug="t.slug" :theme-name="t.name" :cta="signupCta" :consent-text="signupConsent" />
      </template>
      <template v-else>
        <h2 id="signup-h" class="sr-only">
          Plan this {{ isTrip ? 'trip' : 'day' }}
        </h2>
        <!-- A plain link styled as Nuxt UI's xl button: no component code or Nuxt UI styles on the occasion page (#239, #243) -->
        <NuxtLink :to="`/plan/${t.slug}?chat=1`" class="flex w-full items-center justify-center gap-2 rounded-md bg-(--ui-primary) px-3 py-2 text-base font-medium text-white hover:bg-(--ui-primary)/75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ui-primary)">{{ isTrip ? 'Plan this trip' : 'Plan this day' }}</NuxtLink>
        <p class="mt-3 text-center text-sm"><NuxtLink :to="`/plan/${t.slug}/ideas`" class="font-semibold underline underline-offset-2">Or build your own from ideas</NuxtLink></p>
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
      <TellMe v-else input-id="tell-me-here" class="mt-4" autofocus :exclude="t.slug" placeholder="What would make it right?" />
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
  animation: settle 600ms cubic-bezier(.2,.8,.2,1) both;
}
.postcard.is-quiet {
  transform: none;
  animation: none;
  border-radius: var(--theme-radius);
}
@keyframes settle {
  from { opacity: 0; transform: rotate(2deg) translateY(12px); }
  to { opacity: 1; transform: rotate(-1deg); }
}
@media (prefers-reduced-motion: reduce) {
  .postcard { animation: none; }
}
</style>
