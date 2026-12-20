<script setup lang="ts">
/**
 * Near a place, /near/<place> (#131, D182; canvas "Near you · B", the mix
 * chosen 16 Dec): everything on sale by travel time from Accra, Tema,
 * Kotoka airport, Kumasi, Koforidua or Ho, in bands (under 1 hour, 1 to 2,
 * 2 to 3, worth a night). "How far will you go?" is a link per band, so it
 * works without JavaScript and for search engines and assistants, which get
 * an ItemList. Travel times are estimates and say so. Things without a place
 * yet are left out and counted.
 */
definePageMeta({ layout: 'guest', auth: false })

interface Card { slug: string, name: string, kind: string | null, partnerName: string, guestPricePesewas: number | null, priceBasis: string, place?: { lat: number, lng: number } | null, photo: { src: string, alt: string, credit?: string } | null }

const route = useRoute()
const place = startPlace(String(route.params.place ?? ''))
if (!place) throw createError({ statusCode: 404, statusMessage: 'We don\'t have that place yet', fatal: true })
const WITHIN = { '1': 60, '2': 120, '3': 180 } as const
const within = computed(() => WITHIN[String(route.query.within ?? '') as keyof typeof WITHIN] ?? null)
const [{ data }, plannerRules] = await Promise.all([
  useFetch<Card[]>('/api/experiences', { default: () => [] }),
  // Travel estimates are System → Planner's (#661, D275)
  usePlannerRules()
])
const appName = useRuntimeConfig().public.appName || 'Senchi Experiences'
const about = useApproxPrice()

const sorted = computed(() => byTravel(data.value.filter(c => NEAR_KINDS.includes(c.kind ?? '')), place, plannerRules.value.road))
const placed = computed(() => sorted.value.filter(c => c.minutes != null))
const unplaced = computed(() => sorted.value.length - placed.value.length)
const shown = computed(() => within.value == null ? placed.value : placed.value.filter(c => c.kind !== 'stay_night' && shownMinutes(c.minutes!) <= within.value!))
const bands = computed(() => (Object.keys(BAND_TITLES) as TravelBand[])
  .map(b => ({ band: b, title: BAND_TITLES[b], items: shown.value.filter(c => travelBand(c.minutes!, c.kind) === b) }))
  .filter(b => b.items.length))
const price = (c: Card) => c.guestPricePesewas == null ? 'Price to confirm' : `${formatCedis(c.guestPricePesewas)} ${priceBasisLabel(c.priceBasis)}`

const site = useGeoSite()
const title = `Things to do near ${place.name}, by travel time`
useSeoMeta({
  title: `${title} · ${appName}`,
  description: `Day trips, meals and stays at Senchi, near the Volta, sorted by how long they take to reach by road from ${place.name}.`,
  ogTitle: title,
  // Nothing with a place yet: not for search engines (the pages link to each other)
  robots: () => placed.value.length ? 'index, follow' : 'noindex, follow'
})
useHead(() => ({
  titleTemplate: null,
  link: [{ rel: 'canonical', href: nearUrl(site, place.slug) }],
  script: placed.value.length === 0 ? [] : ldScript([{
    '@type': 'ItemList',
    'name': title,
    'itemListElement': placed.value.map((c, i) => ({ '@type': 'ListItem', 'position': i + 1, 'url': experienceUrl(site, c.slug), 'name': c.name }))
  }])
}))
</script>

<template>
  <div class="mx-auto max-w-5xl px-4 pb-16 pt-6 font-sans">
    <h1 class="font-heading text-[1.875rem] font-extrabold leading-[1.1] tracking-[-0.02em]">Near {{ place.name }}, by travel time</h1>
    <p class="mt-2 text-sm text-ds-ink-muted">Times are my estimate by road from {{ place.name }} on an ordinary day, not a route<template v-if="leavesAccra(place.slug)">; Friday evenings out of Accra can take an hour more</template>.</p>
    <nav class="mt-4" aria-label="How far will you go?">
      <p class="text-xs font-extrabold uppercase tracking-wide text-ds-ink-muted">How far will you go?</p>
      <ul class="n-tabs mt-2">
        <li v-for="t in [{ q: '1', label: '1 h' }, { q: '2', label: '2 h' }, { q: '3', label: '3 h' }, { q: '', label: 'Any' }]" :key="t.label">
          <NuxtLink :to="t.q ? `/near/${place.slug}?within=${t.q}` : `/near/${place.slug}`" :aria-current="(t.q ? within === WITHIN[t.q as keyof typeof WITHIN] : within == null) ? 'page' : undefined">{{ t.label }}</NuxtLink>
        </li>
      </ul>
    </nav>

    <p v-if="!bands.length && within != null" class="mt-6 rounded-ds-l bg-ds-surface-muted p-4 text-sm">Nothing that close to {{ place.name }} yet. Partners are joining one area at a time. <NuxtLink :to="`/near/${place.slug}`" class="font-bold underline">See everything</NuxtLink></p>
    <p v-else-if="!bands.length" class="mt-6 rounded-ds-l bg-ds-surface-muted p-4 text-sm">Nothing on the map yet. <NuxtLink to="/" class="font-bold underline">See everything on the home page</NuxtLink></p>
    <section v-for="b in bands" :key="b.band" class="mt-8" :aria-labelledby="`band-${b.band}`">
      <h2 :id="`band-${b.band}`" class="font-heading text-xl font-bold">{{ b.title }}</h2>
      <ul class="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <li v-for="c in b.items" :key="c.slug">
          <NuxtLink :to="`/experiences/${c.slug}`" class="group block">
            <div class="relative h-40 overflow-hidden rounded-ds-l bg-ds-calm">
              <ProductPhoto :photo="c.photo" sizes="20rem" decorative />
            </div>
            <p class="mt-2 font-bold group-hover:underline">{{ c.name }}</p>
            <p class="text-sm text-ds-ink-muted">{{ c.partnerName }}</p>
            <p class="text-sm"><b>{{ travelWords(c.minutes!) }}</b> by road · {{ price(c) }}<span v-if="about(c.guestPricePesewas)" class="text-ds-ink-muted"> ({{ about(c.guestPricePesewas) }})</span></p>
          </NuxtLink>
        </li>
      </ul>
    </section>
    <p v-if="unplaced" class="mt-8 text-[0.8125rem] text-ds-ink-muted">{{ unplaced === 1 ? '1 more thing has no place on the map yet, so it isn\'t listed here.' : `${unplaced} more things have no place on the map yet, so they aren't listed here.` }} <NuxtLink to="/" class="underline">See everything on the home page</NuxtLink></p>
    <p class="mt-4 text-[0.8125rem] text-ds-ink-muted">Also from: <template v-for="(p, i) in START_PLACES.filter(x => x.slug !== place.slug)" :key="p.slug"><NuxtLink :to="`/near/${p.slug}`" class="underline">{{ p.name }}</NuxtLink><template v-if="i < START_PLACES.length - 2">, </template></template></p>
  </div>
</template>

<style scoped>
.n-tabs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; max-width: 24rem; padding: 4px; border-radius: 999px; background: var(--ds-surface-muted); list-style: none; }
.n-tabs a { display: grid; place-items: center; min-height: 44px; border-radius: 999px; font-size: 0.875rem; font-weight: 700; color: var(--ds-ink); }
.n-tabs a[aria-current='page'] { background: #fff; font-weight: 800; box-shadow: 0 1px 4px rgb(0 0 0 / 0.08); }
a:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
