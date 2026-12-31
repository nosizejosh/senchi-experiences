<script setup lang="ts">
/**
 * Set it on the map (#889, D382), inside the Near you sheet: tap where you are
 * or drag the pin; drag the map to look around. The drawing is our own
 * (ghanaMap.ts), so nobody else learns where a guest is; a map company's
 * pictures can take its place in one line (nearMap.ts, MAP_TILES). Loaded only
 * when the guest asks for it. Typing a town does the same job without it.
 */
import type { NearFrom } from '../../shared/utils/nearYou'
import { GHANA_MAP } from '../lib/ghanaMap'
import { nameSpot, TOWNS } from '../lib/ghanaTowns'
import { CLOSEST, FURTHEST, keepView, labelsFor, MAP_TILES, pixelsOf, placeAt, tilesFor, toUnits, type MapView } from '../lib/nearMap'

const props = defineProps<{ start: { lat: number, lng: number } | null, within: number }>()
const spot = defineModel<NearFrom | null>({ required: true })

/** Shorter on a phone on its side, so there is sheet to scroll by around it; measured, like the width */
const height = ref(340)
const box = ref<HTMLElement | null>(null)
const width = ref(390)
const accra = { lat: 5.8, lng: -0.05 }
const view = ref<MapView>(keepView({ ...toUnits(props.start ?? accra), across: props.start ? 70 : 130 }))
let ro: ResizeObserver | null = null
onMounted(() => {
  ro = new ResizeObserver(([e]) => {
    if (!e) return
    width.value = e.contentRect.width || width.value
    height.value = e.contentRect.height || height.value
  })
  if (box.value) ro.observe(box.value)
})
onBeforeUnmount(() => ro?.disconnect())

const viewBox = computed(() => {
  const h = view.value.across * height.value / width.value
  return `${view.value.x - view.value.across / 2} ${view.value.y - h / 2} ${view.value.across} ${h}`
})
const tiles = computed(() => MAP_TILES ? tilesFor(view.value, width.value, height.value, MAP_TILES) : [])
const pin = computed(() => spot.value ? pixelsOf(view.value, spot.value, width.value, height.value) : null)
const labels = computed(() => MAP_TILES ? [] : labelsFor(TOWNS, view.value, width.value, height.value, pin.value))

const zoom = (by: number) => { view.value = keepView({ ...view.value, across: view.value.across * by }) }
function put(px: number, py: number) {
  const p = placeAt(view.value, px, py, width.value, height.value)
  const kept = roundSpot(p.lat, p.lng)
  if (kept && roadReaches(kept)) spot.value = nameSpot(kept, props.within)
}

/* One finger: on the pin it moves the pin, on the map it moves the map, and a tap puts the pin there */
let held: { id: number, x: number, y: number, view: MapView, /** From the finger to the pin's foot, when it's the pin: it moves with the finger, never jumps to it */ pin: { x: number, y: number } | null, moved: boolean } | null = null
const local = (e: PointerEvent) => { const r = box.value!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
function down(e: PointerEvent) {
  if (held || e.button !== 0 || (e.target as Element).closest('button')) return
  const p = local(e)
  const foot = pin.value
  const on = !!foot && Math.abs(p.x - foot.x) < 24 && p.y - foot.y < 12 && foot.y - p.y < 52
  held = { id: e.pointerId, ...p, view: { ...view.value }, pin: on ? { x: foot!.x - p.x, y: foot!.y - p.y } : null, moved: false }
  box.value!.setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if (held?.id !== e.pointerId) return
  const p = local(e)
  if (!held.moved && Math.hypot(p.x - held.x, p.y - held.y) < 6) return
  held.moved = true
  if (held.pin) put(p.x + held.pin.x, p.y + held.pin.y)
  else view.value = keepView({ ...held.view, x: held.view.x - (p.x - held.x) * held.view.across / width.value, y: held.view.y - (p.y - held.y) * held.view.across / width.value })
}
function up(e: PointerEvent) {
  if (held?.id !== e.pointerId) return
  if (e.type === 'pointerup' && !held.moved && !held.pin) { const p = local(e); put(p.x, p.y) }
  held = null
}
</script>

<template>
  <div ref="box" class="nm" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @lostpointercapture="up">
    <svg v-if="!MAP_TILES" class="nm-draw" :viewBox="viewBox" role="img" aria-label="A map of Ghana. To choose without it, type a town.">
      <path :d="GHANA_MAP.neighbours" class="nm-far" />
      <path :d="GHANA_MAP.ghana" class="nm-land" />
      <path :d="GHANA_MAP.rivers" class="nm-river" />
      <path :d="GHANA_MAP.lake" class="nm-lake" />
      <path :d="GHANA_MAP.roads" class="nm-road is-edge" />
      <path :d="GHANA_MAP.roads" class="nm-road" />
    </svg>
    <img v-for="t in tiles" :key="t.key" :src="t.src" alt="" class="nm-tile" :style="{ left: `${t.left}px`, top: `${t.top}px`, width: `${t.size}px`, height: `${t.size}px` }">
    <span v-for="l in labels" :key="l.name" class="nm-town" :class="{ 'is-big': l.rank === 1 }" :style="{ transform: `translate(${l.x}px, ${l.y}px)` }" aria-hidden="true">{{ l.name }}</span>
    <svg v-if="pin" class="nm-pin" :style="{ transform: `translate(${pin.x - 22}px, ${pin.y - 50}px)` }" width="44" height="52" viewBox="0 0 44 52" aria-hidden="true"><path d="M22 51C14 40 4 31 4 20a18 18 0 0 1 36 0c0 11-10 20-18 31z" /><circle cx="22" cy="20" r="6.5" /></svg>
    <div class="nm-zoom">
      <button type="button" aria-label="Closer" :disabled="view.across <= CLOSEST" @click="zoom(0.6)">+</button>
      <button type="button" aria-label="Further out" :disabled="view.across >= FURTHEST" @click="zoom(1 / 0.6)">−</button>
    </div>
    <span v-if="MAP_TILES" class="nm-credit">{{ MAP_TILES.credit }}</span>
  </div>
</template>

<style scoped>
.nm { position: relative; height: min(340px, 45dvh); overflow: hidden; background: #cfe9ec; touch-action: none; cursor: crosshair; user-select: none; }
.nm-draw { position: absolute; inset: 0; width: 100%; height: 100%; }
.nm-draw path { vector-effect: non-scaling-stroke; }
.nm-far { fill: #e6e6e2; }
.nm-land { fill: #f7f6f1; stroke: #b9b9b2; stroke-width: 1; }
.nm-lake { fill: #cfe9ec; stroke: #9fcfd4; stroke-width: 1; }
.nm-river { fill: none; stroke: #9fcfd4; stroke-width: 2; }
.nm-road { fill: none; stroke: #fff; stroke-width: 3; stroke-linejoin: round; stroke-linecap: round; }
.nm-road.is-edge { stroke: #c4c6bd; stroke-width: 5; }
.nm-tile { position: absolute; max-width: none; pointer-events: none; }
.nm-town { position: absolute; left: 0; top: -10px; padding-left: 9px; font-size: 0.8125rem; font-weight: 600; line-height: 20px; white-space: nowrap; color: var(--ds-ink); pointer-events: none; text-shadow: 0 0 3px #fff, 0 0 3px #fff, 0 0 3px #fff; }
.nm-town::before { content: ''; position: absolute; left: -3px; top: 7px; width: 6px; height: 6px; border-radius: 50%; background: var(--ds-ink-muted); }
.nm-town.is-big { font-weight: 800; }
.nm-pin { position: absolute; left: 0; top: 0; pointer-events: none; }
.nm-pin path { fill: var(--ds-primary); stroke: #fff; stroke-width: 3; }
.nm-pin circle { fill: #fff; }
.nm-zoom { position: absolute; right: 12px; bottom: 12px; display: flex; flex-direction: column; gap: 8px; }
.nm-zoom button { width: 44px; height: 44px; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-size: 1.25rem; font-weight: 700; line-height: 1; color: var(--ds-ink); }
.nm-zoom button:disabled { color: var(--ds-ink-muted); border-color: var(--ds-line); }
.nm-zoom button:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
.nm-credit { position: absolute; left: 6px; bottom: 6px; padding: 1px 6px; border-radius: 6px; background: rgb(255 255 255 / 0.9); font-size: 0.8125rem; }
</style>
