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
const guests = computed(() => e.value.maxGuests ? `${e.value.minGuests} to ${e.value.maxGuests}` : `From ${e.value.minGuests}`)

useSeoMeta({
  title: () => `${e.value.name} with ${e.value.partnerName} · ${appName}`,
  description: () => e.value.description || `${e.value.name}, run by ${e.value.partnerName} at Senchi and the Volta.`,
  robots: () => (e.value.draft ? 'noindex, nofollow' : 'index, follow')
})
useHead(() => ({
  titleTemplate: null,
  script: !e.value.draft && e.value.guestPricePesewas
    ? [{
        type: 'application/ld+json',
        innerHTML: JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'Product',
          'name': e.value.name,
          'description': e.value.description ?? undefined,
          'brand': { '@type': 'Organization', 'name': e.value.partnerName },
          'offers': { '@type': 'Offer', 'priceCurrency': 'GHS', 'price': (e.value.guestPricePesewas / 100).toFixed(2), 'availability': 'https://schema.org/InStock' }
        }).replace(/</g, '\\u003c')
      }]
    : []
}))
</script>

<template>
  <article v-if="x" class="mx-auto max-w-3xl px-4 pt-6">
    <UAlert v-if="e.draft" color="warning" variant="subtle" class="mb-4" title="Draft preview" description="Only sys-admins see this page until the product is published." />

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

    <section v-if="e.included.length || e.excluded.length" class="mt-8 grid gap-4 sm:grid-cols-2">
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

    <p v-if="e.meetingPoint" class="mt-6 text-sm">
      <span class="font-semibold">Meeting point:</span> {{ e.meetingPoint }}
    </p>
    <p class="mt-2 text-sm text-theme-muted">
      Book at least {{ e.noticeHours }} hours ahead.
    </p>
  </article>
</template>
