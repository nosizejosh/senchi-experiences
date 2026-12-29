<script setup lang="ts">
import { brandStyle } from '../../../../themes/shared/utils/hostBrandStyle'
/**
 * A partner's public page, /partners/<slug> (#26): who they are and what
 * they run for our guests. Shown once they have a published product; a
 * sys-admin can preview it with ?preview=1. No contact or payout details.
 */
definePageMeta({ layout: 'guest', auth: false, middleware: ['host-brand'] })

interface PartnerPage {
  name: string
  slug: string
  partnerType: string
  draft: boolean
  /** Checks in date (#136): the guest sentence, until when, who issues it */
  checks?: { kind: string, line: string, until: string, issuer: string | null }[]
  products: { slug: string, name: string, kind: string, bookingMode: string, guestPricePesewas: number | null, priceFrom?: boolean, priceBasis: string, draft: boolean, rating?: { average: number, count: number } | null }[]
  /** From its products that show theirs (#774, D464) */
  rating?: { average: number, count: number } | null
}


const route = useRoute()
const appName = useSiteBrand().name
const preview = computed(() => route.query.preview === '1')
const { data: p, error } = await useFetch<PartnerPage>(() => `/api/partners/${route.params.slug}`, { query: computed(() => (preview.value ? { preview: '1' } : {})) })
if (error.value || !p.value) throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })

// A host's own page takes its brand with the add-on on (#142, D304)
const brand = useHostBrand()
useThemeSkin(computed(() => brand.value ? { slug: 'default', tokens: brand.value.tokens, extra: brandStyle(brand.value.tokens) } : null))
useSeoMeta({
  title: () => `${p.value!.name} · ${appName}`,
  description: () => `${p.value!.name} at Senchi and the Volta: what they run for our guests.`,
  robots: () => (p.value!.draft ? 'noindex, nofollow' : 'index, follow')
})
// Published products only, never for a draft partner (#117)
const site = useGeoSite()
useHead(() => ({
  titleTemplate: null,
  script: p.value!.draft ? [] : ldScript(partnerLd(site, { slug: p.value!.slug, name: p.value!.name, products: p.value!.products.filter(x => !x.draft), checks: p.value!.checks ?? [] }))
}))
</script>

<template>
  <article v-if="p" class="mx-auto max-w-3xl px-4 pt-6">
    <p v-if="p.draft" class="mb-4 rounded-ds-m border border-ds-line bg-ds-surface-muted px-4 py-3 text-sm text-ds-ink">
      <strong>Draft preview.</strong> Guests see this page once the partner has a published product.
    </p>
    <p class="text-sm text-theme-muted">{{ PARTNER_TYPE_LABEL[p.partnerType] ?? 'Partner' }}</p>
    <h1 class="font-heading text-3xl sm:text-4xl leading-tight mt-1">{{ p.name }}</h1>
    <p v-if="p.rating" class="mt-2 text-sm"><b>{{ p.rating.average }}</b> out of 5, from {{ p.rating.count }} ratings of what they run. Only someone who booked it and went can rate it.</p>

    <!-- What's on file and in date (#136) -->
    <ul v-if="p.checks?.length" class="mt-4 space-y-2 text-sm">
      <li v-for="c in p.checks" :key="c.kind" class="flex items-start gap-2">
        <svg class="mt-0.5 shrink-0" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="var(--ds-lagoon-deep)" /><path d="M4.5 8.2 7 10.5l4.5-5" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
        <span>{{ c.line }}, until {{ monthYear(c.until) }}.</span>
      </li>
    </ul>

    <h2 class="font-heading text-xl mt-8 mb-3">With our guests</h2>
    <ul class="divide-y divide-theme-border rounded-theme border border-theme-border">
      <li v-for="x in p.products" :key="x.slug">
        <NuxtLink :to="`/experiences/${x.slug}${x.draft ? '?preview=1' : ''}`" class="flex items-center justify-between gap-3 p-3 hover:bg-theme-surface">
          <span>
            {{ x.name }}
            <span v-if="x.draft" class="ml-1 rounded-ds-m border border-ds-line px-1.5 text-xs font-semibold text-ds-ink">Draft</span>
            <RatedMark v-if="x.rating" :rating="x.rating" class="ml-1 text-sm" />
          </span>
          <span class="text-sm text-theme-muted shrink-0">
            {{ x.priceFrom ? unitPriceWords(x) : formatCedis(x.guestPricePesewas) ?? bookingModeLabel(x.bookingMode) }}
          </span>
        </NuxtLink>
      </li>
    </ul>
  </article>
</template>
