<script setup lang="ts">
/**
 * The guide on a map (#1128, D515): a pin is a place they can book, where its
 * own page already says it is; a glow is over a town, and says only that
 * something near that town is coming. The glow's middle is the town's, never
 * the place's, and the page is given no other. The drawing is our own
 * (`ghanaMap.ts`, D382), so nobody else learns where a guest is looking.
 * Loaded only when opened; the list under it says the same without it.
 */
import { GHANA_MAP } from '../../../catalogue/app/lib/ghanaMap'
import { TOWNS } from '../../../catalogue/app/lib/ghanaTowns'
import { CLOSEST, FURTHEST, keepView, labelsFor, pixelsOf, toUnits, type MapView } from '../../../catalogue/app/lib/nearMap'
import { guidePath, placesWords, type GuideArea, type GuideCard } from '../../shared/utils/guide'

const props = defineProps<{ area: GuideArea, /** What the page is showing */ places: GuideCard[] }>()
const emit = defineEmits<{ tell: [place: GuideCard] }>()

const width = ref(358)
const height = 420
const box = ref<HTMLElement | null>(null)
let ro: ResizeObserver | null = null
onMounted(() => {
  ro = new ResizeObserver(([e]) => { width.value = e?.contentRect.width || width.value })
  if (box.value) ro.observe(box.value)
})
onBeforeUnmount(() => ro?.disconnect())

const bySlug = computed(() => new Map(props.places.map(p => [p.slug, p])))
const pins = computed(() => props.area.map.pins.filter(p => bySlug.value.has(p.slug)))
const towns = computed(() => props.area.map.towns.map(t => ({ ...t, places: t.places.filter(s => bySlug.value.has(s)) })).filter(t => t.places.length))
const view = computed<MapView>(() => {
  const all = [...pins.value, ...towns.value].map(toUnits)
  if (!all.length) return keepView({ ...toUnits({ lat: 6.2, lng: 0.08 }), across: 70 })
  const [x1, x2, y1, y2] = [Math.min(...all.map(p => p.x)), Math.max(...all.map(p => p.x)), Math.min(...all.map(p => p.y)), Math.max(...all.map(p => p.y))]
  return keepView({ x: (x1 + x2) / 2, y: (y1 + y2) / 2, across: Math.min(FURTHEST, Math.max(CLOSEST, (x2 - x1) * 1.9, (y2 - y1) * 1.7 * width.value / height)) })
})
const viewBox = computed(() => {
  const h = view.value.across * height / width.value
  return `${view.value.x - view.value.across / 2} ${view.value.y - h / 2} ${view.value.across} ${h}`
})
const labels = computed(() => labelsFor(TOWNS, view.value, width.value, height))
/** A pin is 44 px across, so any two closer than that are one */
interface Mark { key: string, kind: 'pin' | 'glow', x: number, y: number, slugs: string[], towns: string[] }
function apart(all: Mark[]): Mark[] {
  const out: Mark[] = []
  for (const m of all) {
    const by = out.find(o => Math.hypot(o.x - m.x, o.y - m.y) < 44)
    if (by) out[out.indexOf(by)] = { ...by, slugs: [...by.slugs, ...m.slugs], towns: [...by.towns, ...m.towns] }
    else out.push(m)
  }
  return out
}
const pinMarks = computed(() => apart(pins.value.map(p => ({ key: p.slug, kind: 'pin', ...pixelsOf(view.value, p, width.value, height), slugs: [p.slug], towns: [] }))))
const glows = computed(() => apart(towns.value.map(t => ({ key: `town:${t.name}`, kind: 'glow', ...pixelsOf(view.value, t, width.value, height), slugs: t.places, towns: [t.name] }))))
/** What can be booked is open first */
const marks = computed(() => [...pinMarks.value, ...glows.value])
const nearWords = (m: Mark) => m.towns.length > 1 ? `${m.towns.slice(0, -1).join(', ')} and ${m.towns.at(-1)}` : m.towns[0]

const at = ref<string | null>(null)
const open = computed(() => marks.value.find(m => m.key === at.value) ?? marks.value[0] ?? null)
const here = computed(() => open.value?.slugs.map(s => bySlug.value.get(s)!) ?? [])
const says = (m: Mark) => m.slugs.length === 1 ? `${bySlug.value.get(m.slugs[0]!)!.title}, ${m.kind === 'pin' ? 'book it today' : `coming, near ${nearWords(m)}`}` : `${placesWords(m.slugs.length)} ${m.kind === 'pin' ? 'to book today' : `coming, near ${nearWords(m)}`}`
/** How many the map shows of each */
const count = (of: Mark[]) => of.reduce((n, m) => n + m.slugs.length, 0)
/** With no town near, or no address of its own on sale: said in words, since there is nowhere to put it */
const nowhere = computed(() => props.places.length - count(marks.value))
</script>

<template>
  <section aria-labelledby="guide-map-h" class="mt-3" data-guide-map>
    <h2 id="guide-map-h" class="font-heading text-2xl font-extrabold leading-tight tracking-[-0.5px]">Around {{ area.near }}</h2>
    <p class="mt-1.5 text-ds-ink-muted">A pin is a place you can book. A glow is somewhere near there that I'm still trying.</p>
    <div ref="box" class="gm mt-4" :style="{ height: `${height}px` }">
      <svg class="gm-draw" :viewBox="viewBox" aria-hidden="true">
        <path :d="GHANA_MAP.neighbours" class="is-far" /><path :d="GHANA_MAP.ghana" class="is-land" /><path :d="GHANA_MAP.rivers" class="is-river" /><path :d="GHANA_MAP.lake" class="is-lake" /><path :d="GHANA_MAP.roads" class="is-road is-edge" /><path :d="GHANA_MAP.roads" class="is-road" />
      </svg>
      <button v-for="m in glows" :key="m.key" type="button" class="gm-glow" :aria-pressed="open === m" :style="{ transform: `translate(${m.x - 44}px, ${m.y - 44}px)` }" @click="at = m.key"><span aria-hidden="true">{{ m.slugs.length > 1 ? m.slugs.length : '' }}</span><span class="sr-only">{{ says(m) }}</span></button>
      <span v-for="l in labels" :key="l.name" class="gm-town" :style="{ transform: `translate(${l.x}px, ${l.y}px)` }" aria-hidden="true">{{ l.name }}</span>
      <button v-for="m in pinMarks" :key="m.key" type="button" class="gm-pin" :aria-pressed="open === m" :style="{ transform: `translate(${m.x - 22}px, ${m.y - 22}px)` }" @click="at = m.key"><span aria-hidden="true">{{ m.slugs.length > 1 ? m.slugs.length : '' }}</span><span class="sr-only">{{ says(m) }}</span></button>
    </div>
    <ul class="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
      <li v-if="count(pinMarks)" class="flex items-center gap-2"><i class="size-3.5 rounded-full bg-ds-lagoon-deep" aria-hidden="true" />Book it today: {{ count(pinMarks) }}</li>
      <li v-if="count(glows)" class="flex items-center gap-2"><i class="size-3.5 rounded-full border border-ds-line-strong bg-ds-sun" aria-hidden="true" />Coming: {{ count(glows) }}</li>
    </ul>
    <p v-if="nowhere" class="mt-2 text-ds-ink-muted">{{ nowhere === 1 ? 'One more is' : `${nowhere} more are` }} in the list below, with no spot I can show here yet.</p>
    <div v-if="open" role="status" class="mt-4 rounded-ds-xl border border-ds-line p-5" data-guide-open>
      <template v-if="here.length === 1">
        <GuideStatus :bookable="here[0]!.bookable" />
        <h3 class="font-heading mt-2 text-[1.375rem] font-bold leading-tight"><NuxtLink :to="guidePath(here[0]!.slug)" class="underline-offset-2 hover:underline">{{ here[0]!.title }}</NuxtLink></h3>
        <p class="mt-2">{{ here[0]!.bookable ? here[0]!.lead : `Somewhere near ${here[0]!.town}. I'll show you the exact spot once you can book it.` }}</p>
        <button v-if="!here[0]!.bookable" type="button" class="gm-go" @click="emit('tell', here[0]!)">Tell me when</button>
        <NuxtLink v-else :to="guidePath(here[0]!.slug)" class="gm-go">See what happens</NuxtLink>
      </template>
      <template v-else>
        <h3 class="font-heading mb-3 text-xl font-bold">{{ open.kind === 'pin' ? 'You can book these today' : `Coming, near ${nearWords(open)}` }}</h3>
        <ul><li v-for="p in here" :key="p.slug"><GuideRow :place="p" /></li></ul>
      </template>
    </div>
  </section>
</template>

<style scoped>
.gm { position: relative; overflow: hidden; border-radius: var(--ds-radius-xl); background: var(--ds-calm); }
.gm-draw { position: absolute; inset: 0; width: 100%; height: 100%; }
.gm-draw path { vector-effect: non-scaling-stroke; }
.is-far { fill: #efeeea; }
.is-land { fill: #faf8f2; stroke: #cfcabb; stroke-width: 1; }
.is-lake { fill: #9fd3dd; }
.is-river { fill: none; stroke: #9fd3dd; stroke-width: 2; }
.is-road { fill: none; stroke: #fff; stroke-width: 2.5; }
.is-road.is-edge { stroke: #cfcabb; stroke-width: 4; }
.gm-town { position: absolute; left: 0; top: -0.6rem; padding-left: 10px; pointer-events: none; color: var(--ds-ink); font-size: 0.8125rem; font-weight: 700; white-space: nowrap; text-shadow: 0 0 3px #fff, 0 0 3px #fff, 0 0 3px #fff; }
.gm-glow { position: absolute; left: 0; top: 0; display: grid; place-items: start center; width: 88px; height: 88px; padding-top: 8px; border: 1px dashed var(--ds-line-strong); border-radius: 50%; background: color-mix(in srgb, var(--ds-sun) 42%, transparent); color: var(--ds-ink); font-size: 0.875rem; font-weight: 800; }
.gm-glow[aria-pressed="true"] { border: 2px solid var(--ds-ink); }
.gm-pin { position: absolute; left: 0; top: 0; display: grid; place-items: center; width: 44px; height: 44px; border: 3px solid #fff; border-radius: 50%; background: var(--ds-lagoon-deep); color: #fff; font-size: 1rem; font-weight: 800; box-shadow: 0 2px 6px rgb(17 17 17 / 0.3); }
.gm-pin span:first-child:empty { width: 12px; height: 12px; border-radius: 50%; background: #fff; }
.gm-pin[aria-pressed="true"] { background: var(--ds-ink); }
.gm-go { display: inline-flex; align-items: center; min-height: 48px; margin-top: 0.75rem; padding: 0 1.25rem; border-radius: var(--ds-radius-m); background: var(--ds-primary); color: var(--ds-on-primary); font-weight: 700; }
.gm-go:hover { background: var(--ds-primary-hover); }
.gm-glow:focus-visible, .gm-pin:focus-visible, .gm-go:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
