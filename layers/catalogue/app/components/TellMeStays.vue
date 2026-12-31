<script setup lang="ts">
/**
 * "Stays near Akosombo" in the Tell me sheet (#1270, D470, board E3): the way
 * into the other door, with the nights and who said. How many are free is
 * asked for the nights alone; which of them are near is worked out here, so
 * the place isn't sent.
 */
import type { NearFrom } from '../../shared/utils/nearYou'
import { PLANNER_DEFAULTS, type PlannerRules } from '../../shared/utils/plannerDefaults'
import type { StayRange } from '../../shared/utils/stayNights'
import { guestsOf, littleOnes, type StayWho } from '../../shared/utils/stayWho'

const props = defineProps<{ to: NearFrom, range: StayRange, /** "this weekend", or the days they said */ whenWords: string, who: StayWho | null, rules: PlannerRules | null }>()
interface Stay { slug: string, town: string | null, place: { lat: number, lng: number } | null, availability: string, adultsOnly?: boolean, photo: { src: string, alt: string, credit?: string } | null }
const who = computed(() => props.who ?? { adults: 2, children: 0, cot: false })
const stays = ref<Stay[] | null>(null)
const failed = ref(false)
watch(() => `${props.range.date}:${props.range.nights}:${guestsOf(who.value)}:${who.value.children}`, async () => {
  stays.value = null
  failed.value = false
  const r = await $fetch<{ stays: Stay[] }>('/api/stays', { query: { date: props.range.date, nights: props.range.nights, guests: guestsOf(who.value), ...(who.value.children ? { children: who.value.children } : {}) } }).catch(() => null)
  failed.value = !r
  stays.value = r?.stays ?? null
}, { immediate: true })

const road = computed(() => (props.rules ?? PLANNER_DEFAULTS).road)
const free = computed(() => (stays.value ?? []).filter(s => (s.availability === 'open' || s.availability === 'on_request') && takesChildren(s, littleOnes(who.value))))
const near = computed(() => staysByTown(free.value, props.to, road.value, reachFor(free.value, props.to, road.value)).towns)
const line = computed(() => {
  if (failed.value) return 'See what\'s free'
  if (!stays.value) return 'Checking what\'s free…'
  const all = near.value.reduce((n, t) => n + t.stays.length, 0)
  if (!all) {
    const next = nearestStays(free.value, props.to, road.value)
    return next?.town ? `The nearest are in ${next.town}, ${travelWords(next.minutes)} by road` : 'None free then. See other days'
  }
  const own = near.value.find(t => t.own)?.stays.length ?? 0
  return `${all} free ${props.whenWords}${own && own < all ? `, ${own} of them in town` : ''}`
})
const link = computed(() => ({ path: '/stays', query: { date: props.range.date, nights: String(props.range.nights), ...whoQuery(who.value) } }))
const photo = computed(() => near.value[0]?.stays[0]?.photo ?? null)
</script>

<template>
  <NuxtLink :to="link" class="way" data-tile="stays">
    <span class="swatch relative" aria-hidden="true"><ProductPhoto :photo="photo" sizes="5rem" decorative /></span>
    <span class="way-words"><span class="way-name">Stays near {{ to.name }}</span><span class="way-line" role="status">{{ line }}</span></span>
    <svg class="flex-none" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
  </NuxtLink>
</template>
