<script setup lang="ts">
/**
 * Turning round inside one of a venue's photos (#137, D287): drag, arrow
 * keys, plus and minus, or tilt the phone (asked for only when tapped). Open
 * in a headset shows only where the browser has one. When the browser can't
 * draw it (no WebGL, or the photo's host won't share its pixels) the flat
 * photo scrolls sideways instead, so nobody gets a black box.
 */
import { hasHeadset, openScenery, spansOf, within, type Look, type Scenery } from '../lib/lookGl'
import { sceneKind, type Scene } from '../../shared/utils/scenes'
import { photoSrc } from '../../shared/utils/photos'
import { askMotion, watchAim } from '../../../trails/app/lib/trailSensors'
import { off } from '../../../trails/app/lib/trailView'

const props = defineProps<{ scenes: Scene[], label: string }>()
const index = defineModel<number | null>('index', { default: null })
const scene = computed(() => index.value == null ? null : props.scenes[index.value] ?? null)
const prefs = useGuestPrefs()

const dialog = ref<HTMLDialogElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const state = ref<'loading' | 'ready' | 'flat' | 'failed'>('loading')
const tilting = ref(false)
const note = ref('')
const headset = ref(false)
let scenery: Scenery | null = null
let look: Look = { yaw: 0, pitch: 0, fov: 70 }
let spans = { across: 360, down: 180 }
let opener: HTMLElement | null = null
let wanted = 0

function draw () {
  const c = canvas.value
  if (!c || !scenery) return
  look = within(look, spans, { width: c.clientWidth, height: c.clientHeight })
  scenery.draw(look)
}
/** The photo as wide as it's worth fetching: less with Light on data */
const srcOf = (s: Scene) => photoSrc(s.src, prefs.light.value ? 1280 : s.spread >= 360 ? 4096 : 2400)
/** A new canvas for each place: one browser graphics context can't be reused once let go */
const canvasKey = ref(0)

async function openScene () {
  const s = scene.value
  if (!s) return
  const mine = ++wanted
  scenery?.end()
  scenery = null
  canvasKey.value++
  state.value = 'loading'
  look = { yaw: 0, pitch: 0, fov: 70 }
  const img = new Image()
  // Asked for with sharing on: without it the browser won't let WebGL read the photo
  img.crossOrigin = 'anonymous'
  img.src = srcOf(s)
  const ok = await img.decode().then(() => true, () => false)
  if (mine !== wanted) return
  if (!ok) {
    state.value = 'flat'
    return
  }
  await nextTick()
  try {
    spans = spansOf(s.spread, img.naturalWidth, img.naturalHeight)
    scenery = openScenery(canvas.value!, img, s.spread)
    state.value = 'ready'
    await nextTick()
    draw()
  }
  catch {
    state.value = 'flat'
  }
}
watch(index, async (i, was) => {
  const d = dialog.value
  if (!d) return
  if (i == null) {
    if (d.open) d.close()
    return
  }
  if (!d.open) {
    opener = document.activeElement as HTMLElement | null
    d.showModal()
  }
  if (i !== was) await openScene()
})
onMounted(async () => {
  if (index.value != null) {
    opener = document.activeElement as HTMLElement | null
    dialog.value?.showModal()
    await openScene()
  }
  headset.value = await hasHeadset()
})
let stopTilt: (() => void) | null = null
function endTilt () {
  stopTilt?.()
  stopTilt = null
  tilting.value = false
}
function onClose () {
  wanted++
  endTilt()
  scenery?.end()
  scenery = null
  note.value = ''
  index.value = null
  opener?.focus()
}
onBeforeUnmount(() => {
  endTilt()
  scenery?.end()
})

/* Drag and pinch */
const held = new Map<number, { x: number, y: number }>()
let apart = 0
function down (e: PointerEvent) {
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  held.set(e.pointerId, { x: e.clientX, y: e.clientY })
  apart = 0
}
function move (e: PointerEvent) {
  const was = held.get(e.pointerId)
  const c = canvas.value
  if (!was || !c) return
  held.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (held.size === 2) {
    const [a, b] = [...held.values()] as [{ x: number, y: number }, { x: number, y: number }]
    const now = Math.hypot(a.x - b.x, a.y - b.y)
    if (apart) look = { ...look, fov: look.fov * apart / Math.max(1, now) }
    apart = now
  }
  else {
    // The place under the finger stays under it
    const k = look.fov / Math.max(1, c.clientHeight)
    if (tilting.value) endTilt()
    look = { ...look, yaw: look.yaw - (e.clientX - was.x) * k, pitch: look.pitch + (e.clientY - was.y) * k }
  }
  draw()
}
const up = (e: PointerEvent) => { held.delete(e.pointerId); apart = 0 }
function zoom (by: number) {
  look = { ...look, fov: look.fov * by }
  draw()
}
function nudge (yaw: number, pitch: number) {
  endTilt()
  look = { ...look, yaw: look.yaw + yaw, pitch: look.pitch + pitch }
  draw()
}
const KEYS: Record<string, () => void> = { 'ArrowLeft': () => nudge(-10, 0), 'ArrowRight': () => nudge(10, 0), 'ArrowUp': () => nudge(0, 8), 'ArrowDown': () => nudge(0, -8), '+': () => zoom(0.85), '=': () => zoom(0.85), '-': () => zoom(1.18) }
function onKey (e: KeyboardEvent) {
  const f = KEYS[e.key]
  if (!f || state.value !== 'ready') return
  e.preventDefault()
  f()
}

/* Tilt: asked for only here, and only from this tap */
async function tilt () {
  if (tilting.value) {
    endTilt()
    return
  }
  note.value = ''
  if (!await askMotion()) {
    note.value = 'Your phone didn\'t share its movement. Dragging works the same.'
    return
  }
  let from: { heading: number, yaw: number } | null = null
  let heard = false
  tilting.value = true
  stopTilt = watchAim((a) => {
    heard = true
    from ??= { heading: a.heading, yaw: look.yaw }
    look = { ...look, yaw: from.yaw + off(from.heading, a.heading), pitch: a.pitch }
    draw()
  })
  setTimeout(() => {
    if (tilting.value && !heard) {
      endTilt()
      note.value = 'This one doesn\'t tilt. Drag instead.'
    }
  }, 2500)
}
async function wear () {
  note.value = ''
  try {
    endTilt()
    await scenery?.headset(() => draw())
  }
  catch {
    note.value = 'The headset didn\'t open. Try again from its own browser.'
  }
}
const next = computed(() => props.scenes.length > 1 && index.value != null ? (index.value + 1) % props.scenes.length : null)
useEventListener('resize', () => draw())
</script>

<template>
  <dialog ref="dialog" class="look" :aria-label="`${label}: look around`" @close="onClose" @keydown="onKey">
    <template v-if="scene">
      <div class="look-top">
        <p class="look-chip" aria-live="polite">{{ scene.name }}<template v-if="scenes.length > 1"> · {{ (index ?? 0) + 1 }} of {{ scenes.length }}</template></p>
        <button type="button" class="look-round" aria-label="Close" @click="index = null">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </div>
      <canvas
        v-show="state === 'ready'" :key="canvasKey" ref="canvas" class="look-canvas" tabindex="0" role="img"
        :aria-label="`${scene.alt}. Drag or use the arrow keys to look around.`"
        @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @wheel.prevent="e => zoom(e.deltaY > 0 ? 1.08 : 0.93)"
      />
      <p v-if="state === 'loading'" class="look-wait" role="status">Opening {{ scene.name }}…</p>
      <!-- The flat photo, sideways: no WebGL here, or its host won't share it -->
      <div v-else-if="state === 'flat'" class="look-flat" tabindex="0" role="group" :aria-label="`${scene.name}, scrolls sideways`">
        <img :src="srcOf(scene)" :alt="scene.alt" @error="state = 'failed'">
      </div>
      <p v-else-if="state === 'failed'" class="look-wait" role="status">That photo didn't load. Check your signal and open it again.</p>
      <div class="look-foot">
        <p class="text-sm">{{ sceneKind(scene.spread) }}: {{ scene.alt }}<span v-if="scene.credit" class="block text-[0.8125rem] opacity-80">{{ scene.credit }}</span></p>
        <p v-if="note" class="mt-2 text-sm font-bold" role="status">{{ note }}</p>
        <div class="mt-3 flex flex-wrap gap-2">
          <button v-if="state === 'ready'" type="button" class="look-btn look-tilt" :aria-pressed="tilting" @click="tilt">{{ tilting ? 'Stop tilting' : 'Tilt to look' }}</button>
          <button v-if="next != null" type="button" class="look-btn" @click="index = next">Next: {{ scenes[next]!.name }}</button>
          <button v-if="headset && state === 'ready'" type="button" class="look-btn" @click="wear">Open in the headset</button>
        </div>
      </div>
    </template>
  </dialog>
</template>

<style scoped>
.look { width: 100vw; max-width: 100vw; height: 100dvh; max-height: 100dvh; margin: 0; padding: 0; border: 0; background: #111; color: #fff; overflow: hidden; }
.look[open] { display: flex; flex-direction: column; }
.look-top { position: absolute; inset: 0 0 auto; z-index: 1; display: flex; align-items: center; justify-content: space-between; padding: 0.75rem 1rem; pointer-events: none; }
.look-top > * { pointer-events: auto; }
.look-chip { padding: 0.5rem 0.875rem; border-radius: 999px; background: rgb(17 17 17 / 0.82); font-size: 0.875rem; font-weight: 700; }
.look-round { display: grid; place-items: center; width: 2.75rem; height: 2.75rem; border-radius: 999px; background: rgb(17 17 17 / 0.82); color: #fff; }
.look-canvas { flex: 1; min-height: 0; width: 100%; touch-action: none; cursor: grab; }
.look-canvas:active { cursor: grabbing; }
.look-canvas:focus-visible, .look-flat:focus-visible { outline: 3px solid #fff; outline-offset: -3px; }
.look-wait { flex: 1; display: grid; place-items: center; padding: 1rem; text-align: center; }
.look-flat { flex: 1; min-height: 0; overflow-x: auto; }
.look-flat img { height: 100%; width: auto; max-width: none; }
.look-foot { flex: none; padding: 0.875rem 1rem 1.25rem; background: #111; }
.look-btn { display: inline-flex; align-items: center; min-height: 2.75rem; padding: 0 1rem; border-radius: 999px; background: #fff; color: #222; font-size: 0.9375rem; font-weight: 700; }
.look-round:focus-visible, .look-btn:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
@media (hover: hover) and (pointer: fine) { .look-tilt { display: none; } }
</style>
