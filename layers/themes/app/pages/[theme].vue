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
const stopPrice = (i: ThemePage['bundle'][number]) => {
  const p = formatCedis(i.guestPricePesewas)
  if (!p) return null
  const basis = i.priceBasis ? priceBasisLabel(i.priceBasis) : ''
  return basis ? `${p} ${basis}` : p
}
const hours = (m: number | null) => !m ? null : m % 60 === 0 ? `${m / 60} hours` : `${Math.floor(m / 60)} h ${m % 60} min`

// Explain only the booking paths this trip uses
const bundleNote = computed(() => {
  const modes = new Set(t.value.bundle.map(i => i.booking))
  return [
    modes.has('instant') ? 'Instant items confirm when you pay.' : '',
    modes.has('on_request') ? 'On-request items are confirmed by the partner within 4 hours (7am to 8pm), or you get your money back.' : '',
    modes.has('quote') ? 'Quote items are priced for your group and sent to you on WhatsApp.' : '',
    t.value.bundle.every(i => i.guestPricePesewas != null) ? '' : 'Prices appear once our partners confirm their rates in writing.'
  ].filter(Boolean).join(' ')
})

const groupLine = computed(() => {
  const g = t.value.groupSize
  if (!g) return null
  const range = g.min === g.max ? `${g.min}` : `${g.min} to ${g.max}`
  const people = g.max === 1 ? 'person' : 'people'
  const above = g.aboveMaxBy === 'quote' ? `; more than ${g.max} by quote` : g.aboveMaxBy === 'on_request' ? `; more than ${g.max} on request` : ''
  return `${range} ${people}${above}`
})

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
      <NuxtLink v-if="!isInterest && t.bundle.length && takesSignups" :to="`/plan/${t.slug}`" class="plan-link mt-4">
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
        <NuxtLink :to="`/plan/${t.slug}`" class="flex w-full items-center justify-center gap-2 rounded-md bg-(--ui-primary) px-3 py-2 text-base font-medium text-white hover:bg-(--ui-primary)/75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ui-primary)">{{ isTrip ? 'Plan this trip' : 'Plan this day' }}</NuxtLink>
        <p class="mt-3 text-center text-sm"><NuxtLink :to="`/plan/${t.slug}/ideas`" class="font-semibold underline underline-offset-2">Or build your own from ideas</NuxtLink></p>
      </template>
    </section>

    <p v-if="t.content.intro" class="mt-8 text-base leading-relaxed">
      {{ t.content.intro }}
    </p>

    <section v-if="!isInterest && t.bundle.length" class="mt-10" aria-labelledby="included-h">
      <h2 id="included-h" class="font-heading text-xl font-bold">
        {{ quiet ? 'What I arrange' : 'Your day' }}
      </h2>
      <ol class="tickets mt-4">
        <li v-for="(item, i) in t.bundle" :key="item.product" class="ticket">
          <div class="stub" aria-hidden="true">
            <b>{{ i + 1 }}</b>
            <span>stop</span>
          </div>
          <div class="min-w-0 flex-1 px-4 py-3.5">
            <p class="font-bold">
              {{ item.label }}
            </p>
            <p v-if="item.partnerName || hours(item.durationMinutes)" class="mt-0.5 text-sm text-theme-muted">
              <template v-if="item.partnerName">
                Run by <NuxtLink v-if="item.partnerSlug" :to="`/partners/${item.partnerSlug}`" class="underline underline-offset-2 hover:text-theme-ink">{{ item.partnerName }}</NuxtLink>
              </template>
              <template v-if="item.partnerName && hours(item.durationMinutes)">, </template>
              <template v-if="hours(item.durationMinutes)">{{ hours(item.durationMinutes) }}</template>
            </p>
            <div class="mt-2 flex flex-wrap items-center gap-2">
              <span v-if="stopPrice(item)" class="text-sm font-bold">{{ stopPrice(item) }}</span>
              <span v-if="item.booking" class="inline-flex items-center rounded-sm px-1.5 py-1 text-[10px]/3 font-medium ring ring-inset" :class="item.booking === 'instant' ? 'bg-(--ui-primary)/10 text-(--ui-primary) ring-(--ui-primary)/25' : 'bg-ds-surface-muted text-ds-ink ring-ds-line-strong'">{{ bookingModeLabel(item.booking) }}</span>
            </div>
          </div>
          <div v-if="item.photo" class="ticket-photo"><ProductPhoto :photo="item.photo" sizes="5rem" decorative /></div>
        </li>
      </ol>
      <p class="mt-3 text-xs text-theme-muted">
        {{ bundleNote }}<template v-if="!total && t.bundle.some(i => i.guestPricePesewas != null)"> Your total depends on the group; I work it out when you plan.</template>
      </p>
    </section>

    <section v-if="groupLine || (t.policy && !isInterest)" class="mt-10 grid gap-3 sm:grid-cols-2">
      <div v-if="groupLine" class="rounded-ds-l bg-theme-surface p-5">
        <h2 class="font-heading text-lg font-bold mb-1">
          Group size
        </h2>
        <p class="text-sm">
          {{ groupLine }}
        </p>
      </div>
      <div v-if="t.policy && !isInterest" class="rounded-ds-l bg-theme-surface p-5">
        <h2 class="font-heading text-lg font-bold mb-1">
          {{ quiet ? 'If the date moves' : 'Paying and cancelling' }}
        </h2>
        <p v-if="t.policy.wording.dateChange && quiet" class="text-sm">
          {{ t.policy.wording.dateChange }}
        </p>
        <p v-if="t.policy.wording.payment" class="text-sm" :class="{ 'mt-1': quiet }">
          {{ t.policy.wording.payment }}
        </p>
        <p v-if="t.policy.wording.dateChange && !quiet" class="text-sm mt-1">
          {{ t.policy.wording.dateChange }}
        </p>
        <p v-if="t.policy.wording.cancellation" class="text-sm mt-1 text-theme-muted">
          {{ t.policy.wording.cancellation }}
        </p>
        <p v-if="t.policy.wording.weather" class="text-sm mt-1 text-theme-muted">
          {{ t.policy.wording.weather }}
        </p>
      </div>
    </section>

    <section v-if="faqs.length" class="mt-10" aria-labelledby="faq-h">
      <h2 id="faq-h" class="font-heading text-xl font-bold mb-3">
        Questions
      </h2>
      <div class="divide-y divide-theme-border rounded-ds-l border border-theme-border">
        <details v-for="(f, i) in faqs" :key="i" class="group p-4">
          <summary class="flex cursor-pointer list-none justify-between gap-3 font-semibold">
            {{ f.q }}
            <UIcon name="i-lucide-chevron-down" class="size-5 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          <p class="mt-2 text-sm leading-relaxed text-theme-muted">
            {{ f.a }}
          </p>
        </details>
      </div>
    </section>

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
.tickets { display: flex; flex-direction: column; gap: 14px; }
.ticket {
  position: relative;
  display: flex;
  background: var(--theme-bg);
  border: 1px solid var(--theme-border);
  border-radius: var(--ds-radius-l);
}
.ticket::before, .ticket::after {
  content: "";
  position: absolute;
  left: 63px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--theme-bg);
  border: 1px solid var(--theme-border);
}
.ticket::before { top: -8px; clip-path: inset(50% 0 0 0); }
.ticket::after { bottom: -8px; clip-path: inset(0 0 50% 0); }
.ticket-photo { width: 4.5rem; height: 4.5rem; flex: none; align-self: center; margin: 0.625rem 0.75rem 0.625rem 0; overflow: hidden; border-radius: var(--ds-radius-m); background: var(--ds-surface-muted); }
.stub {
  width: 72px;
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border-right: 2px dashed var(--theme-border);
  padding: 12px 0;
}
.stub b { font-family: var(--font-heading); font-size: 1.5rem; font-weight: 800; color: var(--theme-accent); line-height: 1; }
.stub span { margin-top: 2px; font-size: 0.8125rem; font-weight: 600; color: var(--theme-muted); }
@media (prefers-reduced-motion: reduce) {
  .postcard { animation: none; }
}
</style>
