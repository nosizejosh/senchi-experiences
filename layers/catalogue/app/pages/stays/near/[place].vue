<script setup lang="ts">
/**
 * Stays near a place, /stays/near/<place> (#1270, D469): one for each place a
 * guest can start from and each town with a stay, for search engines and
 * assistants, which get the answer first and an ItemList. Every time is our
 * estimate, as on /near. "See what's free" keeps the place on the phone and
 * opens the Stays door there; the page itself knows nobody's dates.
 */
definePageMeta({ layout: 'guest', auth: false })

interface Near { slug: string, name: string, lat: number, lng: number, reach: number, stays: Array<{ slug: string, name: string, partnerName: string, town: string | null, minutes: number, guestPricePesewas: number | null, priceFrom?: boolean, priceBasis: string, photo: { src: string, alt: string, credit?: string } | null }>, unplaced: number, others: Array<{ slug: string, name: string }> }
const route = useRoute()
const { data, error } = await useFetch<Near>(`/api/stays/near/${encodeURIComponent(String(route.params.place ?? ''))}`)
if (error.value || !data.value) throw createError({ statusCode: 404, statusMessage: 'We don\'t have that place yet', fatal: true })
const near = data.value
const appName = useSiteBrand().name
const about = useApproxPrice()
const { setTo } = useTrip()

const inside = near.stays.filter(s => s.minutes <= near.reach)
/** The page's list: what is near, or the nearest town that has one */
const shown = inside.length ? inside : near.stays.filter(s => s.town === near.stays[0]?.town)
/** "2 stays in Akosombo and 9 stays in Senchi (about 20 min by road)": the answer, before anything else */
const answer = (() => {
  if (!near.stays.length) return `I have no stay on the map near ${near.name} yet.`
  const towns = [...new Set(shown.map(s => s.town))].map((town) => {
    const here = shown.filter(s => s.town === town)
    const m = Math.min(...here.map(s => s.minutes))
    return `${here.length === 1 ? '1 stay' : `${here.length} stays`}${town ? ` in ${town}` : ''}${town === near.name ? '' : ` (${m === 0 ? 'right there' : `${travelWords(m)} by road`})`}`
  })
  const list = towns.length > 1 ? `${towns.slice(0, -1).join(', ')} and ${towns.at(-1)}` : towns[0]!
  return inside.length ? `Near ${near.name} I have ${list}.` : `I have nowhere within ${reachWords(near.reach)} of ${near.name} yet. The nearest: ${list}.`
})()
const prices = shown.map(s => s.guestPricePesewas).filter((p): p is number => p != null)
const low = prices.length ? formatCedis(Math.min(...prices)) : null

const site = useGeoSite()
const title = `Stays near ${near.name}`
useSeoMeta({
  title: `${title} · ${appName}`,
  description: `${answer}${low ? ` From ${low} a night.` : ''} Times are estimates by road.`,
  ogTitle: title,
  robots: inside.length ? 'index, follow' : 'noindex, follow'
})
useHead({
  titleTemplate: null,
  link: [{ rel: 'canonical', href: staysNearUrl(site, near.slug) }],
  script: ldScript([
    ...(inside.length ? [{ '@type': 'ItemList', 'name': title, 'description': answer, 'itemListElement': shown.map((s, i) => ({ '@type': 'ListItem', 'position': i + 1, 'url': experienceUrl(site, s.slug), 'name': s.name })) }] : []),
    breadcrumbLd(site, [{ name: 'Stays', path: '/stays' }, { name: title, path: `/stays/near/${near.slug}` }])
  ]) as never
})
const keep = () => setTo({ slug: startPlace(near.slug)?.slug ?? null, name: near.name, lat: near.lat, lng: near.lng })
</script>

<template>
  <div class="mx-auto max-w-5xl px-4 pb-16 pt-6 font-sans">
    <h1 class="font-heading text-[1.875rem] font-extrabold leading-[1.1] tracking-[-0.02em]">{{ title }}</h1>
    <p class="mt-3 max-w-2xl text-base" data-answer>{{ answer }}<template v-if="low"> Prices start at {{ low }} a night.</template></p>
    <NuxtLink to="/stays" class="go mt-5" @click="keep">See what's free for your dates</NuxtLink>
    <ul v-if="shown.length" class="mt-8 grid gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
      <li v-for="s in shown" :key="s.slug">
        <NuxtLink :to="`/stays/${s.slug}`" class="group block">
          <div class="relative h-44 overflow-hidden rounded-ds-l bg-ds-calm"><ProductPhoto :photo="s.photo" sizes="20rem" decorative /></div>
          <h2 class="mt-2 font-bold group-hover:underline">{{ s.name }}</h2>
          <p class="text-sm text-ds-ink-muted">{{ s.partnerName }}</p>
          <p v-if="toWords(s, near as never, s.minutes)" class="text-sm font-bold">{{ toWords(s, near as never, s.minutes) }}</p>
          <p class="text-sm">{{ unitPriceWords(s) ?? 'Price to confirm' }}<span v-if="about(s.guestPricePesewas)" class="text-ds-ink-muted"> ({{ about(s.guestPricePesewas) }})</span></p>
        </NuxtLink>
      </li>
    </ul>
    <p class="mt-8 text-[0.8125rem] text-ds-ink-muted">Times are my estimate by road from {{ near.name }} on an ordinary day.<template v-if="near.unplaced"> {{ near.unplaced === 1 ? '1 more stay has' : `${near.unplaced} more stays have` }} no place on the map yet.</template></p>
    <nav class="mt-4 text-sm" aria-label="Stays near other places">
      <p class="font-bold">Stays near</p>
      <ul class="flex flex-wrap gap-x-4"><li v-for="p in near.others" :key="p.slug"><NuxtLink :to="`/stays/near/${p.slug}`" class="inline-flex min-h-11 items-center underline underline-offset-2">{{ p.name }}</NuxtLink></li></ul>
    </nav>
  </div>
</template>

<style scoped>
.go { display: inline-flex; align-items: center; min-height: 52px; padding: 0 1.5rem; border-radius: var(--ds-radius-l); background: var(--ds-primary); color: var(--ds-on-primary); font-weight: 800; }
a:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
