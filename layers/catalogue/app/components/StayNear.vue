<script setup lang="ts">
/**
 * Stay near what you're doing (#1270, D470, board P2): in the planner's stay
 * sheet, the day's stops along their road, then the places that sleep everyone
 * by how near they are, with the map on a tap. With no stop on the map it is
 * the list by fit, as it was (#207). Loaded with the first stay opened.
 */
import type { RoadRules } from '../../shared/utils/plannerDefaults'
import { nearScore, nearWords, stopsApart, type StopToDo } from '../../shared/utils/nearStops'

interface Pick { slug: string, name: string, partnerName: string, photo?: { src: string, alt: string, credit?: string } | null, place?: { lat: number, lng: number } | null, town?: string | null }
interface Choice { key: string, why: string[], tight?: boolean, totalPesewas: number | null, agreed?: boolean, picks: Pick[] }
const props = defineProps<{
  stops: StopToDo[]
  options: Choice[]
  /** The rooms on the plan now, and whether I picked them */
  current: string | null
  mine: boolean
  nights: number
  road: RoadRules
}>()
const emit = defineEmits<{ pick: [key: string] }>()

const names = (o: Choice) => { const n = o.picks.map(p => p.name); return n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : n[0] ?? '' }
const near = (o: Choice) => nearWords(o.picks[0]!.place, props.stops, props.road)
/** Nearest to the stops first; ties, and a day with no stop on the map, keep the order of best fit */
const list = computed(() => {
  const all = props.stops.length ? props.options.map((o, i) => ({ o, i, n: nearScore(o.picks[0]!.place, props.stops, props.road) })).sort((a, b) => a.n - b.n || a.i - b.i).map(x => x.o) : props.options
  const now = all.find(o => o.key === props.current)
  return [...(now ? [now] : []), ...all.filter(o => o !== now)].slice(0, 6)
})
/** No stop is on the map yet: near the place they chose instead */
const place = computed(() => props.stops[0]?.product === '' ? props.stops[0].noun : null)
const apart = computed(() => stopsApart(props.stops, props.road))
const line = computed(() => props.stops.slice(0, 4))
/** The stay on the plan leads the list whatever its distance, and the words say so */
const order = computed(() => {
  const [first, next] = list.value
  const far = (o?: Choice) => o ? nearScore(o.picks[0]!.place, props.stops, props.road) : Infinity
  return first?.key === props.current && next && far(next) < far(first) ? `come right after ${props.mine ? 'my pick' : 'yours'}` : 'come first'
})
const caps = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const mapping = ref(false)
const placed = computed(() => list.value.flatMap(o => o.picks.slice(0, 1).map(p => ({ slug: o.key, name: names(o), town: p.town, place: p.place }))).filter(p => p.place))
</script>

<template>
  <div class="mt-4" data-stay-near>
    <h3 class="font-heading text-lg font-extrabold">{{ place ? `Stay near ${place}` : stops.length ? 'Stay near what you\'re doing' : 'Places that sleep all of you' }}</h3>
    <p v-if="stops.length" class="mt-1 text-sm text-theme-muted">{{ place ? `The nearest ${order}.` : apart ? apart.words.replace('come first', order) : `Your day is ${stops[0]!.town ? `in ${stops[0]!.town}` : `at ${stops[0]!.noun}`}, so the nearest ${order}.` }}</p>
    <ol v-if="line.length > 1 && apart" class="sn-line" aria-label="Your stops, in order">
      <li v-for="(s, i) in line" :key="s.product">
        <span class="sn-dot" aria-hidden="true" />
        <b class="block">{{ caps(s.noun.replace(/^the /, '')) }}</b>
        <span v-if="s.town" class="block text-[0.8125rem] text-theme-muted">in {{ s.town }}</span>
        <span v-if="i < line.length - 1" class="sn-leg">{{ apart.legs[i] ? travelWords(apart.legs[i]!).replace('about ', '') : 'next door' }}</span>
      </li>
    </ol>

    <ul class="mt-3">
      <li v-for="o in list" :key="o.key" class="border-t border-theme-border">
        <component :is="o.key === current ? 'div' : 'button'" :type="o.key === current ? undefined : 'button'" class="stay-alt sn-row" :data-stay="o.key" @click="o.key !== current && emit('pick', o.key)">
          <span class="sn-photo" aria-hidden="true"><ProductPhoto :photo="o.picks[0]!.photo ?? null" sizes="4.5rem" decorative /></span>
          <span class="min-w-0 flex-1">
            <span class="block font-bold">{{ names(o) }}<span v-if="o.key === current" class="sn-mine">{{ mine ? 'My pick' : 'Your stay' }}</span></span>
            <span class="block text-[0.8125rem] text-theme-muted">{{ o.picks[0]!.partnerName }}<template v-if="o.picks[0]!.town">, {{ o.picks[0]!.town }}</template></span>
            <span v-if="near(o)" class="block text-[0.8125rem] font-bold">{{ near(o) }}</span>
            <span v-if="!near(o) || o.tight" class="block text-[0.8125rem]">{{ caps(o.why.map(w => w.charAt(0).toLowerCase() + w.slice(1)).join(', ')) }}</span>
            <span class="block text-sm">{{ o.totalPesewas != null ? `${formatCedis(o.totalPesewas)}, ${nights === 1 ? '1 night' : `${nights} nights`}` : 'Price to confirm' }}<template v-if="o.agreed"> (with your company's prices)</template></span>
          </span>
          <svg v-if="o.key !== current" class="flex-none" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
        </component>
      </li>
    </ul>
    <p v-if="!list.some(o => o.key !== current)" class="text-sm font-bold">No other place sleeps all of you then.</p>

    <template v-if="placed.length && stops.length">
      <button type="button" class="sn-map" :aria-expanded="mapping" @click="mapping = !mapping">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14" /></svg>
        {{ mapping ? 'Hide the map' : 'See them on the map' }}
      </button>
      <LazyStaysMap v-if="mapping" class="mt-3" :stays="placed" :stops="stops.filter(s => s.product).map(s => ({ name: caps(s.noun.replace(/^the /, '')), place: s.place }))" @pick="key => key !== current && emit('pick', key)" />
    </template>
  </div>
</template>

<style scoped>
.sn-line { position: relative; display: flex; justify-content: space-between; gap: 0.5rem; margin-top: 1.75rem; padding: 0 0.25rem; text-align: center; font-size: 0.875rem; line-height: 1.25; }
.sn-line li { position: relative; flex: 1; }
.sn-line li + li::before { content: ''; position: absolute; z-index: 0; top: 14px; right: 50%; width: 100%; border-top: 2px dashed var(--ds-line-strong); }
.sn-dot { position: relative; z-index: 1; display: block; width: 30px; height: 30px; margin: 0 auto 0.375rem; border: 5px solid var(--theme-surface); border-radius: 50%; background: var(--theme-accent); box-shadow: 0 0 0 2px var(--theme-accent); }
.sn-leg { position: absolute; top: -1.125rem; left: 50%; width: 100%; font-size: 0.8125rem; font-weight: 700; }
.sn-row { display: flex; width: 100%; align-items: center; gap: 0.875rem; padding: 0.75rem 0; border: 0; border-radius: 0; background: none; text-align: left; }
.sn-photo { position: relative; flex: none; width: 72px; height: 72px; overflow: hidden; border-radius: var(--ds-radius-m); background: var(--ds-surface-muted); }
.sn-mine { display: inline-block; margin-left: 0.5rem; padding: 0.0625rem 0.5rem; border-radius: 999px; background: var(--ds-ink); color: #fff; font-size: 0.75rem; font-weight: 700; vertical-align: 1px; }
.sn-map { display: flex; width: 100%; align-items: center; justify-content: center; gap: 0.5rem; min-height: 48px; margin-top: 0.5rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; font-size: 0.875rem; font-weight: 700; }
button:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
