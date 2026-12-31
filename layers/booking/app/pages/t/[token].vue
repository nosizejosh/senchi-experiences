<script setup lang="ts">
/**
 * The trip card, /t/<token> (#287, D66, canvas "Trip card"): what the group
 * needs for the day and nothing private. The occasion's look and cover, the
 * date, where and when to meet with Directions, Add to my calendar, the day's
 * stops at their times, and Plan your own. Anyone with the link can open it;
 * it shows no names, contact details, amounts or payment state, can't pay or
 * change anything, and isn't indexed. The cover is the link's preview image.
 */
import type { TripStop } from '../../../shared/utils/tripCard'

definePageMeta({ layout: 'guest', auth: false })

interface Trip { theme: string, occasion: string, tokens: ThemeTokens | null, title: string | null, invite: string | null, cover: { src: string, alt: string } | null, date: string, nights: number | null, stops: TripStop[] }

const route = useRoute()
const directions = useDirections()
const token = String(route.params.token ?? '')
const appName = useSiteBrand().name
const { data, error } = await useFetch<Trip>(`/api/trips/${token}`, { key: `trip-${token}` })
if (error.value || !data.value) throw createError({ statusCode: 404, statusMessage: 'Trip not found', fatal: true })
const trip = computed(() => data.value!)
useThemeSkin(computed(() => ({ slug: trip.value.theme, tokens: trip.value.tokens })))
// Light on data (#113): the occasion's colour instead of the cover photo
const { light } = useGuestPrefs()

const title = computed(() => tripTitle(trip.value))
const longDay = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const meet = computed(() => meetPoint(trip.value.stops))
const days = computed(() => [...new Set(trip.value.stops.map(s => s.date))])
/** Add to my calendar works once the page's script has arrived (slow 3G, #52) */
const ready = ref(false)
onMounted(() => { ready.value = true })

function addToCalendar() {
  const ics = buildIcs(tripEvents(trip.value.stops), { name: title.value, uid: `trip-${trip.value.date}`, brand: { name: appName }, url: window.location.href, note: 'Times are the plan; each partner confirms theirs.' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }))
  a.download = `${trip.value.theme}-${trip.value.date}.ics`
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

// The link's preview is fetched from outside: an uploaded photo needs the site in its address (#744)
const { origin } = useGeoSite()
useSeoMeta({
  title: () => `${title.value}, ${longDay(trip.value.date)} · ${appName}`,
  ogTitle: () => `${title.value}, ${longDay(trip.value.date)}`,
  description: () => trip.value.invite ?? `The plan for ${longDay(trip.value.date)} at Senchi.`,
  ogDescription: () => trip.value.invite ?? `The plan for ${longDay(trip.value.date)} at Senchi.`,
  ogImage: () => trip.value.cover ? photoAbsolute(trip.value.cover.src, origin) : undefined,
  robots: 'noindex, nofollow'
})
useHead({ titleTemplate: null, meta: [{ name: 'referrer', content: 'no-referrer' }] })
</script>

<template>
  <div class="pb-24 font-sans">
    <div class="hero">
      <img v-if="trip.cover && !light" :src="photoSrc(trip.cover.src, 960)" :srcset="photoSrcset(trip.cover.src, [480, 768, 960, 1280]) ?? undefined" sizes="100vw" :alt="trip.cover.alt" class="hero-img" width="1200" height="600" fetchpriority="high">
      <div class="hero-text mx-auto max-w-xl px-4">
        <p class="text-sm font-bold opacity-90">You're invited</p>
        <h1 class="font-heading text-3xl font-extrabold leading-tight tracking-[-0.02em]">{{ title }}</h1>
        <p class="mt-1.5 text-base">{{ longDay(trip.date) }}<template v-if="trip.nights">, {{ trip.nights === 1 ? '1 night' : `${trip.nights} nights` }}</template></p>
      </div>
    </div>
    <div class="mx-auto max-w-xl px-4">
      <!-- No signal (#52): the card comes from the phone -->
      <OfflineNote text="No signal. This is the trip card as it was when you last opened it." class="mt-4" />
      <p v-if="trip.invite" class="mt-4 text-base">{{ trip.invite }}</p>
      <div v-if="meet" class="meet mt-4">
        <p class="font-extrabold">{{ meet.pickup ? `Pick-up at ${meet.time}` : `Meet at ${meet.time}` }}</p>
        <p v-if="meet.place" class="mt-0.5 text-sm">{{ meet.place }}</p>
        <p v-else-if="meet.pickup" class="mt-0.5 text-sm">Your driver collects you in Accra; the organiser has the place.</p>
        <div class="mt-3 flex flex-wrap gap-2">
          <a v-if="meet.place" :href="directions(meet.place, meet.at)" target="_blank" rel="noopener" class="chip">Directions</a>
          <a v-if="meet.gate?.path" :href="meet.gate.path" class="chip">See the gate</a>
          <button type="button" class="chip" :disabled="!ready" @click="addToCalendar">Add to my calendar</button>
        </div>
      </div>
      <h2 class="mt-6 text-lg font-extrabold">The day</h2>
      <template v-for="d in days" :key="d">
        <p v-if="days.length > 1" class="mt-3 text-sm font-bold text-theme-muted">{{ longDay(d) }}</p>
        <ul class="mt-2 space-y-2.5">
          <li v-for="s in trip.stops.filter(x => x.date === d)" :key="`${s.date}-${s.time}-${s.label}`" class="flex gap-3 text-sm">
            <b class="w-11 shrink-0 tabular-nums">{{ s.time }}</b>
            <span>{{ s.label }}<span v-if="s.place" class="block text-[0.8125rem] text-theme-muted">{{ s.place }}</span></span>
          </li>
        </ul>
      </template>
      <p class="mt-4 text-[0.8125rem] text-theme-muted">Times are the plan; each partner confirms theirs.</p>
      <NuxtLink :to="occasionPath(trip.theme)" class="own mt-6">Plan your own day at Senchi</NuxtLink>
    </div>
  </div>
</template>

<style scoped>
.hero { position: relative; display: flex; align-items: flex-end; min-height: 18rem; overflow: hidden; background: var(--theme-accent); color: var(--theme-accent-ink); }
.hero-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.hero-img + .hero-text { color: #fff; text-shadow: 0 1px 12px rgb(0 0 0 / 0.55); }
.hero-text { position: relative; width: 100%; padding-bottom: 1.25rem; }
.hero:has(.hero-img)::after { content: ''; position: absolute; inset: 0; background: linear-gradient(180deg, transparent 35%, rgb(0 0 0 / 0.6) 100%); }
.hero:has(.hero-img) .hero-text { z-index: 1; }
.meet { padding: 1rem; border-radius: var(--ds-radius-l); background: var(--ds-calm); }
.chip { display: inline-flex; align-items: center; min-height: 2.75rem; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: var(--ds-surface-raised); font-size: 0.875rem; font-weight: 700; color: var(--ds-ink); }
.own { display: flex; align-items: center; justify-content: center; min-height: 3.25rem; border-radius: 999px; background: var(--ds-ink); color: #fff; font-weight: 800; }
</style>
