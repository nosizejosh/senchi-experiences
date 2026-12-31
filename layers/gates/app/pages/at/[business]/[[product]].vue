<script setup lang="ts">
/**
 * The way to a gate, /at/<business> and /at/<business>/<product> (#1307,
 * D484, design D): one link for a guest, a driver or the partner's own
 * messages. No sign-in and no map: the words and the road come with the page.
 * It says where the gate is now, whenever the link was sent; and that they
 * take no guests, once nothing of theirs is on sale.
 */
import { gateSentence, type GateView } from '../../../../shared/utils/gate'

type Public = { state: 'on', gate: GateView, version: number, business: string, book: { label: string, path: string } } | { state: 'off', business: string }
definePageMeta({ layout: 'guest', auth: false })
const route = useRoute()
const rest = computed(() => [route.params.business, route.params.product].filter(Boolean).join('/'))
const { data, error } = await useFetch<Public>(() => `/api/gates/at/${rest.value}`)
if (error.value || !data.value) throw createError({ statusCode: error.value?.statusCode === 429 ? 429 : 404, statusMessage: error.value?.statusCode === 429 ? 'Too many requests' : 'Page not found', fatal: true })
const on = computed(() => data.value?.state === 'on' ? data.value : null)
const appName = useSiteBrand().name
const site = useGeoSite()
const link = computed(() => `${site.origin.replace(/\/+$/, '')}/at/${rest.value}`)
const title = computed(() => on.value ? `The gate at ${on.value.business}` : `${data.value!.business} isn't taking guests now`)
const said = computed(() => { const s = on.value ? gateSentence(on.value.gate) : ''; return s ? s[0]!.toUpperCase() + s.slice(1) : '' })
useSeoMeta({
  title: () => `${title.value} · ${appName}`,
  ogTitle: () => title.value,
  description: () => said.value || undefined,
  ogDescription: () => said.value || undefined,
  ogImage: () => on.value ? `${site.origin.replace(/\/+$/, '')}/api/gates/card/${rest.value}?v=${on.value.version}` : undefined,
  ogImageWidth: 1200,
  ogImageHeight: 630,
  // The product's page is the one to find in a search; this is for somebody on their way
  robots: 'noindex, follow'
})
const place = computed(() => (on.value ? ldScript([{ '@context': 'https://schema.org', '@type': 'Place', 'name': title.value, 'description': said.value, 'url': link.value, 'geo': { '@type': 'GeoCoordinates', 'latitude': on.value.gate.pin.lat, 'longitude': on.value.gate.pin.lng } }]) : []) as Array<{ type: 'application/ld+json', innerHTML: string }>)
useHead({ titleTemplate: null, link: [{ rel: 'canonical', href: link }], script: place })
onNuxtReady(() => {
  const g = on.value?.gate
  if (g) void keepGate(g.photo ? [g.photo.small, g.photo.large] : [])
  else void dropGate()
})
</script>

<template>
  <div class="pt-4">
    <template v-if="on">
      <OfflineNote text="No signal. This page is kept on your phone." class="mx-auto mb-4 max-w-[28rem]" />
      <GateGuide :gate="on.gate" :over="on.business" :share="link" />
      <div class="book">
        <p>{{ on.business }} takes bookings here</p>
        <NuxtLink :to="on.book.path">{{ on.book.label }}</NuxtLink>
      </div>
    </template>
    <div v-else class="off">
      <h1>{{ title }}</h1>
      <p>So I don't show the way to their gate. If you've booked, your booking page has it.</p>
      <NuxtLink to="/">See what else is on</NuxtLink>
    </div>
  </div>
</template>

<style scoped>
.book { display: flex; align-items: center; justify-content: space-between; gap: 1rem; max-width: 30rem; margin: 1.5rem auto 0; padding: 1rem 1rem 0; border-top: 1px solid var(--ds-line); font-size: 0.875rem; }
.book p { color: var(--ds-ink-muted); }
.book a { display: inline-flex; align-items: center; min-height: 2.75rem; font-weight: 700; text-align: right; text-decoration: underline; text-underline-offset: 3px; }
.off { max-width: 30rem; margin: 1rem auto 0; padding-inline: 1rem; }
.off h1 { font-size: 1.75rem; font-weight: 800; line-height: 1.15; letter-spacing: -0.025em; }
.off p { margin-top: 0.5rem; }
.off a { display: flex; align-items: center; justify-content: center; min-height: 3rem; margin-top: 1rem; border: 1px solid var(--ds-line-strong); border-radius: 0.75rem; font-weight: 700; }
</style>
