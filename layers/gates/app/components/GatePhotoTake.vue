<script setup lang="ts">
/**
 * One photo of the gate, with a ring on the gate itself (#1307, design D).
 * The phone makes it smaller before it is sent, which also leaves out where
 * it was taken. `tap` tells the page the camera is opening, so the pin is
 * found while they take it.
 */
import { smallerPhoto } from '../../../field/app/utils/scoutPhoto'

export interface TakenPhoto { blob: Blob, spot: { x: number, y: number } }
defineProps<{ /** One it has already */ had?: { src: string, spot: { x: number, y: number } | null } | null, label?: string }>()
const photo = defineModel<TakenPhoto | null>({ required: true })
const emit = defineEmits<{ tap: [], taken: [] }>()
const url = ref('')
const busy = ref(false)
const failed = ref(false)
async function take(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  busy.value = true
  failed.value = false
  const blob = await smallerPhoto(file, 1600).catch(() => null)
  busy.value = false
  failed.value = !blob
  if (!blob) return
  if (url.value) URL.revokeObjectURL(url.value)
  url.value = URL.createObjectURL(blob)
  photo.value = { blob, spot: { x: 50, y: 50 } }
  emit('taken')
}
onBeforeUnmount(() => { if (url.value) URL.revokeObjectURL(url.value) })
const move = (x: number, y: number) => { if (photo.value) photo.value = { ...photo.value, spot: { x: Math.round(Math.min(Math.max(x, 0), 100)), y: Math.round(Math.min(Math.max(y, 0), 100)) } } }
function tapAt(e: MouseEvent) {
  // A key's click has no place
  if (!e.detail) return
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
  move((e.clientX - box.left) / box.width * 100, (e.clientY - box.top) / box.height * 100)
}
const STEPS: Record<string, [number, number]> = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }
function key(e: KeyboardEvent) {
  const s = STEPS[e.key]
  if (!s || !photo.value) return
  e.preventDefault()
  move(photo.value.spot.x + s[0], photo.value.spot.y + s[1])
}
</script>

<template>
  <div>
    <template v-if="photo && url">
      <button type="button" class="shot" aria-label="Where the gate is in your photo. Tap it to move the ring, or use the arrow keys." @click="tapAt" @keydown="key">
        <img :src="url" alt=""><span class="ring" aria-hidden="true" :style="{ left: `${photo.spot.x}%`, top: `${photo.spot.y}%` }" />
      </button>
      <div class="under"><p>Tap the photo to move the ring.</p><label class="link">Take it again<input type="file" accept="image/*" capture="environment" class="sr-only" :disabled="busy" @click="emit('tap')" @change="take"></label></div>
    </template>
    <template v-else>
      <div v-if="had" class="shot is-had"><img :src="had.src" alt="The gate now"><span v-if="had.spot" class="ring" aria-hidden="true" :style="{ left: `${had.spot.x}%`, top: `${had.spot.y}%` }" /></div>
      <label class="take" :class="{ 'is-small': had }"><GateIcon name="camera" /><b>{{ busy ? 'Keeping it…' : had ? 'Take a new photo' : label ?? 'Take the photo' }}</b><input type="file" accept="image/*" capture="environment" class="sr-only" :disabled="busy" @click="emit('tap')" @change="take"></label>
    </template>
    <p v-if="failed" class="bad" role="alert">That photo didn't open. Take it again.</p>
  </div>
</template>

<style scoped>
.shot { position: relative; display: block; width: 100%; overflow: hidden; border-radius: 1.125rem; line-height: 0; touch-action: manipulation; }
.shot img { width: 100%; height: auto; max-height: none; }
.ring { position: absolute; width: 36%; aspect-ratio: 1; transform: translate(-50%, -50%); border: 3px solid #fff; border-radius: 50%; box-shadow: 0 0 0 2px rgb(34 34 34 / 0.55), inset 0 0 0 2px rgb(34 34 34 / 0.35); pointer-events: none; }
.under { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; font-size: 0.875rem; color: var(--ds-ink-muted); }
.link { display: inline-flex; align-items: center; min-height: 2.75rem; font-weight: 700; color: var(--ds-ink); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.take { display: grid; place-items: center; align-content: center; gap: 0.5rem; min-height: 11rem; border: 2px dashed var(--ds-line-strong); border-radius: 1.125rem; background: var(--ds-surface-raised); cursor: pointer; }
.take.is-small { display: flex; align-items: center; justify-content: center; min-height: 3.25rem; margin-top: 0.5rem; border: 1px solid var(--ds-line-strong); border-radius: 0.75rem; }
.take svg { color: var(--ds-primary); }
label:has(input:focus-visible), .shot:focus-visible { outline: 3px solid var(--ds-focus); outline-offset: 2px; }
.bad { margin-top: 0.5rem; font-size: 0.875rem; font-weight: 600; color: var(--ds-danger); }
</style>
