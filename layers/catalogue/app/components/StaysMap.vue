<script setup lang="ts">
/**
 * Stays on the map (#1270, D470): around a place on the Stays door, and around
 * the day's stops in the planner. The drawing is our own (`ghanaMap.ts`, D382),
 * so nobody else learns where a guest is looking. It shows everything it was
 * given, so there is nothing to drag; stays too close to tap apart are one
 * pin, and the list under the map says which. Loaded only on a tap. The list
 * on the page says the same without it.
 */
import { GHANA_MAP } from '../lib/ghanaMap'
import { TOWNS } from '../lib/ghanaTowns'
import { CLOSEST, FURTHEST, keepView, labelsFor, pixelsOf, toUnits, type MapView } from '../lib/nearMap'

interface Pin { slug: string, name: string, town?: string | null, place?: { lat: number, lng: number } | null }
const props = defineProps<{
  stays: Pin[]
  /** The place they chose, or the day's stops */
  to?: { name: string, lat: number, lng: number, visit?: true } | null
  stops?: Array<{ name: string, place: { lat: number, lng: number } }>
  /** Where a stay in the list goes; without it, tapping one picks it */
  link?: (stay: never) => string | Record<string, unknown>
}>()
const emit = defineEmits<{ pick: [slug: string] }>()

const width = ref(358)
const height = 280
const box = ref<HTMLElement | null>(null)
let ro: ResizeObserver | null = null
onMounted(() => {
  ro = new ResizeObserver(([e]) => { width.value = e?.contentRect.width || width.value })
  if (box.value) ro.observe(box.value)
})
onBeforeUnmount(() => ro?.disconnect())

const placed = computed(() => props.stays.filter((s): s is Pin & { place: { lat: number, lng: number } } => !!s.place))
/** A map company's place isn't put on our own map (`visit`): its terms */
const marks = computed(() => [...(props.to && !props.to.visit ? [{ name: props.to.name, place: { lat: props.to.lat, lng: props.to.lng } }] : []), ...props.stops ?? []])
const view = computed<MapView>(() => {
  const all = [...placed.value.map(s => s.place), ...marks.value.map(m => m.place)].map(toUnits)
  if (!all.length) return keepView({ ...toUnits({ lat: 6.2, lng: 0.08 }), across: 70 })
  const [x1, x2, y1, y2] = [Math.min(...all.map(p => p.x)), Math.max(...all.map(p => p.x)), Math.min(...all.map(p => p.y)), Math.max(...all.map(p => p.y))]
  // Room for a pin above the topmost and a name beside the rightmost
  const across = Math.min(FURTHEST, Math.max(CLOSEST, (x2 - x1) * 1.7, (y2 - y1) * 1.9 * width.value / height))
  return keepView({ x: (x1 + x2) / 2, y: (y1 + y2) / 2, across })
})
const viewBox = computed(() => {
  const h = view.value.across * height / width.value
  return `${view.value.x - view.value.across / 2} ${view.value.y - h / 2} ${view.value.across} ${h}`
})
const labels = computed(() => labelsFor(TOWNS, view.value, width.value, height))
/** A pin is 44 px across, so any two closer than that are one */
const pins = computed(() => {
  const out: Array<{ x: number, y: number, stays: Pin[] }> = []
  for (const s of placed.value) {
    const p = pixelsOf(view.value, s.place, width.value, height)
    const by = out.find(o => Math.hypot(o.x - p.x, o.y - p.y) < 44)
    if (by) by.stays.push(s)
    else out.push({ ...p, stays: [s] })
  }
  return out
})
const at = ref<string | null>(null)
const open = computed(() => pins.value.find(p => p.stays[0]!.slug === at.value) ?? null)
const pinWords = (p: { stays: Pin[] }) => p.stays.length === 1 ? p.stays[0]!.name : `${p.stays.length} stays${p.stays[0]!.town ? ` in ${p.stays[0]!.town}` : ''}`
</script>

<template>
  <div data-stays-map>
    <div ref="box" class="sm">
      <svg class="sm-draw" :viewBox="viewBox" aria-hidden="true">
        <path :d="GHANA_MAP.neighbours" class="is-far" />
        <path :d="GHANA_MAP.ghana" class="is-land" />
        <path :d="GHANA_MAP.rivers" class="is-river" />
        <path :d="GHANA_MAP.lake" class="is-lake" />
        <path :d="GHANA_MAP.roads" class="is-road is-edge" />
        <path :d="GHANA_MAP.roads" class="is-road" />
      </svg>
      <span v-for="l in labels" :key="l.name" class="sm-town" :style="{ transform: `translate(${l.x}px, ${l.y}px)` }" aria-hidden="true">{{ l.name }}</span>
      <span v-for="m in marks" :key="m.name" class="sm-mark" :style="{ transform: `translate(${pixelsOf(view, m.place, width, height).x - 7}px, ${pixelsOf(view, m.place, width, height).y - 7}px)` }"><span class="sr-only">{{ m.name }}</span></span>
      <button v-for="p in pins" :key="p.stays[0]!.slug" type="button" class="sm-pin" :class="{ 'is-on': open === p }" :aria-expanded="open === p" :style="{ transform: `translate(${p.x - 22}px, ${p.y - 44}px)` }" @click="at = open === p ? null : p.stays[0]!.slug">
        <span class="sm-dot" aria-hidden="true">{{ p.stays.length }}</span><span class="sr-only">{{ pinWords(p) }}</span>
      </button>
    </div>
    <ul v-if="open" class="mt-2" :aria-label="pinWords(open)">
      <li v-for="s in open.stays" :key="s.slug" class="border-b border-ds-line">
        <NuxtLink v-if="link" :to="link(s as never)" class="sm-row">{{ s.name }}</NuxtLink>
        <button v-else type="button" class="sm-row" @click="emit('pick', s.slug)">{{ s.name }}</button>
      </li>
    </ul>
    <p v-else class="mt-2 text-sm text-ds-ink-muted">Tap a pin to see what's there.</p>
    <p class="mt-1 text-[0.8125rem] text-ds-ink-muted">The map is my own drawing, and roughly right. Shapes: <a class="underline" href="https://www.naturalearthdata.com" rel="noopener">Natural Earth</a>. Towns: <a class="underline" href="https://www.geonames.org" rel="noopener">GeoNames</a>.</p>
  </div>
</template>

<style scoped>
.sm { position: relative; height: 280px; overflow: hidden; border: 1px solid var(--ds-line); border-radius: var(--ds-radius-l); background: #dfeef2; }
.sm-draw { position: absolute; inset: 0; width: 100%; height: 100%; }
.sm-draw path { vector-effect: non-scaling-stroke; }
.is-far { fill: #efeeea; }
.is-land { fill: #faf8f2; stroke: #cfcabb; stroke-width: 1; }
.is-lake { fill: #9fd3dd; }
.is-river { fill: none; stroke: #9fd3dd; stroke-width: 2; }
.is-road { fill: none; stroke: #fff; stroke-width: 2.5; }
.is-road.is-edge { stroke: #cfcabb; stroke-width: 4; }
.sm-town { position: absolute; left: 0; top: -0.6rem; padding-left: 10px; color: var(--ds-ink); font-size: 0.8125rem; font-weight: 700; white-space: nowrap; text-shadow: 0 0 3px #fff, 0 0 3px #fff, 0 0 3px #fff; }
.sm-mark { position: absolute; left: 0; top: 0; width: 14px; height: 14px; border: 3px solid #fff; border-radius: 50%; background: var(--ds-lagoon-deep); box-shadow: 0 0 0 1.5px var(--ds-lagoon-deep); }
.sm-pin { position: absolute; left: 0; top: 0; display: grid; place-items: center; width: 44px; height: 44px; }
.sm-dot { display: grid; place-items: center; min-width: 30px; height: 30px; padding: 0 8px; border: 2px solid #fff; border-radius: 999px; background: var(--ds-primary); color: var(--ds-on-primary); font-size: 0.875rem; font-weight: 800; box-shadow: 0 2px 6px rgb(17 17 17 / 0.3); }
.sm-pin.is-on .sm-dot { background: var(--ds-ink); }
.sm-row { display: flex; width: 100%; min-height: 48px; align-items: center; font-weight: 700; text-align: left; color: var(--ds-ink); }
.sm-pin:focus-visible .sm-dot, .sm-row:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
