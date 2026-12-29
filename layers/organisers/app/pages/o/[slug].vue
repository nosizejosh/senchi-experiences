<script setup lang="ts">
/**
 * A tour organiser's public page, /o/<slug> (#892, D415, D416, canvas
 * "Organisers", 1): who they are, and a ticket for each trip they list. A
 * ticket opens the trip itself; with one trip on, its ticket leads. A paused
 * organiser's page says so and names nobody.
 */
import type { OrganiserTrip } from '../../../server/utils/openTrips'

definePageMeta({ layout: 'guest', auth: false })

type Page = { paused: true } | { paused: false, name: string, slug: string, ref: string | null, photo: string | null, line: string, takes: string[], trips: Omit<OrganiserTrip, 'listed'>[] }
const route = useRoute()
const { data, error } = await useFetch<Page>(`/api/organisers/${route.params.slug}`)
if (error.value || !data.value) throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })
const p = computed(() => data.value!.paused ? null : data.value as Extract<Page, { paused: false }>)
const brand = useSiteBrand()
useThemeSkin(null)

const support = whatsappLink(useRuntimeConfig().public.supportWhatsapp as string | undefined)
const reportLink = computed(() => support && p.value ? `${support}?text=${encodeURIComponent(`I want to report the organiser page /o/${p.value.slug}: `)}` : null)
const site = useGeoSite()
// What someone books after seeing their page is theirs too (#992, D429)
onMounted(() => { if (p.value?.ref) rememberOrganiser(p.value.ref) })
useSeoMeta({
  title: () => p.value ? `${p.value.name}, group trips · ${brand.name}` : `This page isn't open · ${brand.name}`,
  description: () => p.value ? `${p.value.line} See ${p.value.name}'s trips and take a place.`.slice(0, 200) : undefined,
  ogTitle: () => p.value ? `Come along with ${p.value.name}` : undefined,
  robots: () => p.value ? 'index, follow' : 'noindex, nofollow'
})
if (p.value) useHead({ link: [{ rel: 'canonical', href: `${site.origin}/o/${p.value.slug}` }] })
useHead(() => ({
  titleTemplate: null,
  script: p.value ? ldScript([{ '@type': 'ProfilePage', '@id': `${site.origin}/o/${p.value.slug}`, 'url': `${site.origin}/o/${p.value.slug}`, 'mainEntity': { '@type': 'Person', 'name': p.value.name, 'description': p.value.line, 'jobTitle': 'Tour organiser', ...(p.value.photo ? { image: `${site.origin}${p.value.photo}` } : {}) } }]) : []
}))
</script>

<template>
  <div v-if="p" class="pb-10 font-sans">
    <section class="bg-ds-surface-tint text-ds-ink">
      <div class="mx-auto max-w-xl px-4 py-5">
        <div class="flex items-center gap-4">
          <img v-if="p.photo" :src="p.photo" :alt="`Photo of ${p.name}`" width="104" height="104" fetchpriority="high" class="size-[104px] flex-none rounded-ds-xl object-cover">
          <div class="min-w-0">
            <h1 class="font-heading text-[1.875rem] font-extrabold leading-[1.1] tracking-[-0.02em]">{{ p.name }}</h1>
            <p class="mt-1.5 text-sm">Organises group trips</p>
          </div>
        </div>
        <p class="mt-3.5 text-[1.0625rem] leading-relaxed">{{ p.line }}</p>
        <p v-if="p.takes.length" class="mt-2 text-sm"><b>Takes out:</b> {{ organiserGroupWords(p.takes).join(', ').toLowerCase() }}</p>
        <div class="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p class="flex items-center gap-2 text-sm font-bold">
            <svg width="22" height="22" viewBox="0 0 24 24" class="flex-none text-ds-lagoon-deep" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6z" /><path d="M9 12l2 2 4-4" /></svg>
            {{ brand.name }} has spoken to them and seen their ID
          </p>
          <ShareButton :title="`Come along with ${p.name}`" :text="p.line" />
        </div>
      </div>
    </section>
    <div class="mx-auto max-w-xl px-4">
      <section class="mt-6" aria-labelledby="o-trips">
        <h2 id="o-trips" class="font-heading text-[1.375rem] font-extrabold">Come along</h2>
        <ul v-if="p.trips.length" class="mt-3 space-y-3">
          <li v-for="t in p.trips" :key="t.code"><OrganiserTicket :trip="t" /></li>
        </ul>
        <p v-else class="mt-2 text-base">No trips are open to join just now. If {{ p.name }} sent you a trip's link, open that.</p>
      </section>
      <OrganiserHow :name="p.name" class="mt-8" />
      <p class="mt-7 flex flex-wrap gap-x-6 text-sm font-bold">
        <a v-if="support" :href="support" target="_blank" rel="noopener" class="inline-flex min-h-[44px] items-center underline">Ask a person</a>
        <a v-if="reportLink" :href="reportLink" target="_blank" rel="noopener" class="inline-flex min-h-[44px] items-center underline">Report this page</a>
      </p>
    </div>
  </div>
  <div v-else class="mx-auto max-w-xl px-4 py-12 font-sans">
    <h1 class="font-heading text-[1.875rem] font-extrabold leading-tight">This page isn't open just now</h1>
    <p class="mt-3 text-base">Nobody new can join these trips. If you're already in one, your plan and anything you've paid are safe, and a person can help.</p>
    <p class="mt-5 flex flex-wrap gap-3">
      <a v-if="support" :href="support" target="_blank" rel="noopener" class="inline-flex min-h-[52px] items-center rounded-full bg-ds-primary px-6 font-extrabold text-white">Ask a person</a>
      <NuxtLink to="/" class="inline-flex min-h-[52px] items-center rounded-full border border-ds-line-strong px-6 font-bold">See what's on</NuxtLink>
    </p>
  </div>
</template>
