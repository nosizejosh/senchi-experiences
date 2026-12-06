<script setup lang="ts">
/**
 * A partner's public page, /partners/<slug> (#26): who they are and what
 * they run for our guests. Shown once they have a published product; a
 * sys-admin can preview it with ?preview=1. No contact or payout details.
 */
definePageMeta({ layout: 'guest', auth: false })

interface PartnerPage {
  name: string
  slug: string
  partnerType: string
  draft: boolean
  products: { slug: string, name: string, kind: string, bookingMode: string, guestPricePesewas: number | null, priceBasis: string, draft: boolean }[]
}


const route = useRoute()
const appName = useRuntimeConfig().public.appName || 'Senchi Experiences'
const preview = computed(() => route.query.preview === '1')
const { data: p, error } = await useFetch<PartnerPage>(() => `/api/partners/${route.params.slug}`, { query: computed(() => (preview.value ? { preview: '1' } : {})) })
if (error.value || !p.value) throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })

useThemeSkin(null)
useSeoMeta({
  title: () => `${p.value!.name} · ${appName}`,
  description: () => `${p.value!.name} at Senchi and the Volta: what they run for our guests.`,
  robots: () => (p.value!.draft ? 'noindex, nofollow' : 'index, follow')
})
// Published products only, never for a draft partner (#117)
const site = useGeoSite()
useHead(() => ({
  titleTemplate: null,
  script: p.value!.draft ? [] : ldScript(partnerLd(site, { slug: p.value!.slug, name: p.value!.name, products: p.value!.products.filter(x => !x.draft) }))
}))
</script>

<template>
  <article v-if="p" class="mx-auto max-w-3xl px-4 pt-6">
    <p v-if="p.draft" class="mb-4 rounded-ds-m border border-ds-line bg-ds-surface-muted px-4 py-3 text-sm text-ds-ink">
      <strong>Draft preview.</strong> Guests see this page once the partner has a published product.
    </p>
    <p class="text-sm text-theme-muted">{{ PARTNER_TYPE_LABEL[p.partnerType] ?? 'Partner' }}</p>
    <h1 class="font-heading text-3xl sm:text-4xl leading-tight mt-1">{{ p.name }}</h1>

    <h2 class="font-heading text-xl mt-8 mb-3">With our guests</h2>
    <ul class="divide-y divide-theme-border rounded-theme border border-theme-border">
      <li v-for="x in p.products" :key="x.slug">
        <NuxtLink :to="`/experiences/${x.slug}${x.draft ? '?preview=1' : ''}`" class="flex items-center justify-between gap-3 p-3 hover:bg-theme-surface">
          <span>
            {{ x.name }}
            <span v-if="x.draft" class="ml-1 rounded-ds-m border border-ds-line px-1.5 text-xs font-semibold text-ds-ink">Draft</span>
          </span>
          <span class="text-sm text-theme-muted shrink-0">
            {{ formatCedis(x.guestPricePesewas) ?? bookingModeLabel(x.bookingMode) }}
          </span>
        </NuxtLink>
      </li>
    </ul>
  </article>
</template>
