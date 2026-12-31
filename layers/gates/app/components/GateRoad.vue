<script setup lang="ts">
/**
 * The last stretch of road, running up to the photo of the gate (#1307,
 * design D). The photo stands on the side of the road the gate is on, and
 * all of it turns round with `gate`. Drawn from the answers alone: no map
 * loads. Everything is placed in hundredths of its own width, so it is one
 * drawing at any size.
 */
import { gateRoadWords, type GateView } from '../../shared/utils/gate'

const props = defineProps<{ gate: GateView, /** Shown to nobody: the other way round, waiting */ off?: boolean }>()
const emit = defineEmits<{ show: [] }>()
const right = computed(() => props.gate.side === 'right')
const at = computed(() => props.gate.place as 'before' | 'after' | 'across')
/** For a gate on the left; the other side is the same drawing seen in a mirror. In the drawing's own 390 */
const ROAD = 'M292 420C300 300 312 230 304 170S290 60 302 -20'
const LAY = {
  after: { way: 'M296 352C300 262 306 198 302 170S280 128 238 128', turn: 'M254 111L238 128L254 145', photo: 20, mark: 266, span: 'M354 240h8V132h-8', metres: 186 },
  before: { way: 'M296 352C300 262 306 284 302 256S280 214 238 214', turn: 'M254 197L238 214L254 231', photo: 106, mark: 40, span: 'M354 210h8V66h-8', metres: 138 },
  across: { way: 'M296 352C300 290 306 240 302 212S280 170 238 170', turn: 'M254 153L238 170L254 187', photo: 62, mark: 92, span: 'M369 112v50', metres: 0 }
} as const
const lay = computed(() => LAY[at.value])
const pc = (n: number) => `${(n / 3.9).toFixed(3)}%`
const x = (n: number) => pc(right.value ? 390 - n : n)
const TREES = [[44, 344, 1.1], [150, 306, 0.9]] as const
/** A filling station is what most people name, so it has its own picture; anything else is a building */
const fuel = computed(() => /\b(?:station|total|shell|goil|star ?oil|filling|fuel|petrol)\b/i.test(props.gate.landmark ?? ''))
</script>

<template>
  <div class="gr">
    <svg viewBox="0 0 390 390" role="img" :aria-label="gateRoadWords(gate)" class="gr-road">
      <rect width="390" height="390" class="g-land" />
      <g :transform="right ? 'matrix(-1 0 0 1 390 0)' : undefined">
        <path :d="ROAD" class="g-verge" /><path :d="ROAD" class="g-tar" /><path :d="ROAD" class="g-line" />
        <g v-for="[tx, ty, s] in at === 'after' ? TREES : [TREES[0]]" :key="tx" :transform="`translate(${tx} ${ty}) scale(${s})`"><path d="M-3 0v16h6V0z" class="g-trunk" /><path d="M-22 4c-6-16 6-28 16-26 6-12 24-10 26 4 12 4 12 22 0 24z" class="g-leaf" /></g>
        <path :d="lay.way" class="g-way" /><path :d="lay.turn" class="g-way" />
        <path v-if="at === 'across' || gate.metres" :d="lay.span" class="g-span" />
        <circle v-if="at === 'across'" cx="369" cy="170" r="8" class="g-here" />
        <circle cx="296" cy="352" r="17" fill="#fff" /><circle cx="296" cy="352" r="11" class="g-you" />
      </g>
    </svg>
    <span class="gr-mark" aria-hidden="true" :style="{ left: x(300), top: pc(lay.mark) }">
      <svg viewBox="0 0 24 24" width="22" height="22">
        <template v-if="fuel"><path d="M2 4h20v5H2z" fill="#c23a5a" /><path d="M5 9v10M19 9v10" stroke="#8c8c8c" stroke-width="2" /><path d="M9 12h6v7H9z" fill="#6a6a6a" /><path d="M1 20h22" stroke="#a8582f" stroke-width="2" /></template>
        <template v-else><path d="M4 9l8-6 8 6v11H4z" fill="#0b7a78" /><path d="M10 20v-6h4v6z" fill="#fff" /><path d="M1 20h22" stroke="#a8582f" stroke-width="2" /></template>
      </svg>
      <span>{{ gate.landmark }}</span>
    </span>
    <span v-if="gate.metres && at !== 'across'" class="gr-m" aria-hidden="true" :style="{ left: x(362), top: pc(lay.metres) }">{{ gate.metres }} m</span>
    <component :is="gate.photo ? 'button' : 'div'" :type="gate.photo ? 'button' : undefined" class="gr-pic" :style="{ left: pc(right ? 160 : 14), top: pc(lay.photo) }" :tabindex="off ? -1 : undefined" @click="gate.photo && emit('show')">
      <GatePicture :gate="gate" :eager="!off" />
      <span v-if="gate.photo" class="gr-cap">Tap to fill the screen</span>
    </component>
  </div>
</template>

<style scoped>
.gr { position: relative; width: 100%; aspect-ratio: 1; overflow: hidden; background: #f6e3cb; }
.gr-road { position: absolute; inset: 0; width: 100%; height: 100%; }
.g-land { fill: #f6e3cb; }
.g-verge { fill: none; stroke: #dba47b; stroke-width: 104; }
.g-tar { fill: none; stroke: #67645f; stroke-width: 76; }
.g-line { fill: none; stroke: #fff; stroke-width: 4; stroke-dasharray: 20 18; }
.g-trunk { fill: #7a6350; }
.g-leaf { fill: #3c7f58; }
.g-way { fill: none; stroke: var(--ds-primary); stroke-width: 10; stroke-linecap: round; stroke-linejoin: round; }
.g-span { fill: none; stroke: #222; stroke-width: 2.5; }
.g-here { fill: #0b7a78; stroke: #fff; stroke-width: 3; }
.g-you { fill: var(--ds-primary); }
.gr-mark { position: absolute; transform: translate(-50%, -50%); display: inline-flex; align-items: center; gap: 0.375rem; width: max-content; max-width: 42%; min-height: 2.375rem; padding: 0.25rem 0.75rem 0.25rem 0.5rem; border-radius: 999px; background: #fff; color: #222; font-size: 0.875rem; font-weight: 700; line-height: 1.15; }
.gr-mark svg { flex: none; }
.gr-mark span { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow-wrap: anywhere; }
.gr-m { position: absolute; transform: translate(-50%, -50%); padding: 0.125rem 0.5rem; border-radius: 999px; background: #f6e3cb; color: #222; font-size: 0.9375rem; font-weight: 800; white-space: nowrap; }
.gr-pic { position: absolute; width: 55.4%; aspect-ratio: 1; overflow: hidden; padding: 0; border: 5px solid #fff; border-radius: 1.5rem; background: #dfeef0; }
.gr-pic:focus-visible { outline: 3px solid var(--ds-focus); outline-offset: 2px; }
.gr-cap { position: absolute; right: 0.375rem; bottom: 0.375rem; padding: 0.1875rem 0.5rem; border-radius: 999px; background: rgb(255 255 255 / 0.94); color: #4a4a4a; font-size: 0.75rem; font-weight: 600; line-height: 1.35; }
</style>
