<script setup lang="ts">
/**
 * A theme's guest page at its short address, e.g. /lake-day-out (#26, D30).
 * Server-rendered and re-skinned with the theme's tokens; answer-first
 * summary, what's arranged, group size, payment and cancellation, FAQs
 * (PRD Search and AI visibility). Interest-list themes, and every theme
 * until booking opens, show the "tell me when" sign-up.
 */
definePageMeta({ layout: 'guest', auth: false })

interface ThemePage {
  slug: string
  name: string
  status: 'bookable' | 'interest'
  bookingMode: string | null
  groupSize: { min: number, max: number, aboveMaxBy?: string } | null
  bundle: { product: string, label: string, booking?: string }[]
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
const isInterest = computed(() => t.value.status === 'interest')
const takesSignups = computed(() => isInterest.value || !config.bookingOpen)
const faqs = computed(() => t.value.content.faqs ?? [])

// Explain only the booking paths this trip uses
const bundleNote = computed(() => {
  const modes = new Set(t.value.bundle.map(i => i.booking))
  return [
    modes.has('instant') ? 'Instant items confirm when you pay.' : '',
    modes.has('on_request') ? 'On-request items are confirmed by the partner within 4 hours (7am to 8pm), or you get your money back.' : '',
    modes.has('quote') ? 'Quote items are priced for your group and sent to you on WhatsApp.' : '',
    'Prices appear once our partners confirm their rates in writing.'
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
useHead(() => ({
  titleTemplate: null,
  script: faqs.value.length
    ? [{
        type: 'application/ld+json',
        // FAQ answers are plain text from the seed; JSON.stringify escapes them
        innerHTML: JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          'mainEntity': faqs.value.map(f => ({ '@type': 'Question', 'name': f.q, 'acceptedAnswer': { '@type': 'Answer', 'text': f.a } }))
        }).replace(/</g, '\\u003c')
      }]
    : []
}))
</script>

<template>
  <article v-if="theme" class="mx-auto max-w-3xl px-4">
    <nav class="pt-4 text-sm text-theme-muted" aria-label="Breadcrumb">
      <NuxtLink to="/" class="hover:text-theme-ink">Occasions</NuxtLink>
      <span aria-hidden="true"> / </span>
      <span>{{ t.name }}</span>
    </nav>

    <header class="pt-6 pb-6">
      <p v-if="isInterest" class="text-sm font-medium text-theme-accent mb-2">
        Coming soon
      </p>
      <h1 class="font-heading text-3xl sm:text-5xl leading-tight">
        {{ t.name }}
      </h1>
      <p v-if="t.content.tagline" class="mt-3 text-lg sm:text-xl">
        {{ t.content.tagline }}
      </p>
      <p v-if="t.content.summary" class="mt-3 text-theme-muted">
        {{ t.content.summary }}
      </p>
    </header>

    <section class="mb-8" aria-labelledby="signup-h">
      <template v-if="takesSignups">
        <h2 id="signup-h" class="font-heading text-xl mb-1">
          {{ isInterest ? 'Hear when it opens' : `Booking opens in ${config.bookingOpensText}` }}
        </h2>
        <p class="text-sm text-theme-muted mb-3">
          {{ isInterest ? 'Leave a WhatsApp number or email and we will message you once.' : 'Join the list and we will message you when you can book.' }}
        </p>
        <InterestSignup :theme-slug="t.slug" :theme-name="t.name" :cta="signupCta" :consent-text="signupConsent" />
      </template>
      <template v-else>
        <h2 id="signup-h" class="sr-only">
          Plan this trip
        </h2>
        <UButton :to="`/plan/${t.slug}`" size="xl" block label="Plan this trip" />
      </template>
    </section>

    <p v-if="t.content.intro" class="text-base leading-relaxed mb-8">
      {{ t.content.intro }}
    </p>

    <section v-if="!isInterest && t.bundle.length" class="mb-8" aria-labelledby="included-h">
      <h2 id="included-h" class="font-heading text-xl mb-3">
        What's arranged
      </h2>
      <ul class="divide-y divide-theme-border rounded-theme border border-theme-border">
        <li v-for="item in t.bundle" :key="item.product" class="flex items-center justify-between gap-3 p-3">
          <span>{{ item.label }}</span>
          <UBadge v-if="item.booking" variant="subtle" :color="item.booking === 'instant' ? 'primary' : 'neutral'" class="shrink-0">
            {{ bookingModeLabel(item.booking) }}
          </UBadge>
        </li>
      </ul>
      <p class="mt-2 text-xs text-theme-muted">
        {{ bundleNote }}
      </p>
    </section>

    <section v-if="groupLine || t.policy" class="mb-8 grid gap-3 sm:grid-cols-2">
      <div v-if="groupLine" class="rounded-theme bg-theme-surface p-4">
        <h2 class="font-heading text-lg mb-1">
          Group size
        </h2>
        <p class="text-sm">
          {{ groupLine }}
        </p>
      </div>
      <div v-if="t.policy && !isInterest" class="rounded-theme bg-theme-surface p-4">
        <h2 class="font-heading text-lg mb-1">
          Paying and cancelling
        </h2>
        <p v-if="t.policy.wording.payment" class="text-sm">
          {{ t.policy.wording.payment }}
        </p>
        <p v-if="t.policy.wording.dateChange" class="text-sm mt-1">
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

    <section v-if="faqs.length" class="mb-8" aria-labelledby="faq-h">
      <h2 id="faq-h" class="font-heading text-xl mb-3">
        Questions
      </h2>
      <div class="divide-y divide-theme-border rounded-theme border border-theme-border">
        <details v-for="(f, i) in faqs" :key="i" class="group p-4">
          <summary class="cursor-pointer font-medium list-none flex justify-between gap-3">
            {{ f.q }}
            <UIcon name="i-lucide-chevron-down" class="size-5 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <p class="mt-2 text-sm text-theme-muted leading-relaxed">
            {{ f.a }}
          </p>
        </details>
      </div>
    </section>
  </article>
</template>
