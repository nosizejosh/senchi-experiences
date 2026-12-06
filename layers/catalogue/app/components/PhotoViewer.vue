<script setup lang="ts">
/**
 * Full-screen photos (#228): opens at the photo tapped, swipe or use the
 * arrows (on screen or the keyboard) to move, Esc or Close to leave, and
 * focus goes back to what opened it. Each photo shows its alt text as a
 * caption and its credit. Used by PhotoGallery on listings and the planner.
 */
type Photo = { src: string, alt: string, credit?: string }
const props = defineProps<{ photos: Photo[], label: string }>()
/** The photo shown, or null when closed */
const index = defineModel<number | null>('index', { default: null })

const dialog = ref<HTMLDialogElement | null>(null)
const strip = ref<HTMLDivElement | null>(null)
let opener: HTMLElement | null = null
const reduce = () => import.meta.client && matchMedia('(prefers-reduced-motion: reduce)').matches

function show(i: number, smooth: boolean) {
  const el = strip.value
  if (!el) return
  el.scrollTo({ left: i * el.clientWidth, behavior: smooth && !reduce() ? 'smooth' : 'auto' })
}
async function follow(i: number | null, was?: number | null) {
  const d = dialog.value
  if (!d) return
  if (i == null) {
    if (d.open) d.close()
    return
  }
  if (!d.open) {
    opener = document.activeElement as HTMLElement | null
    d.showModal()
    await nextTick()
    show(i, false)
  }
  else if (i !== was) show(i, true)
}
watch(index, follow)
// PhotoGallery mounts this only when a photo is first tapped (#243): open at once
onMounted(() => follow(index.value))
function onClose() {
  index.value = null
  opener?.focus()
}
function go(step: 1 | -1) {
  if (index.value == null) return
  index.value = (index.value + step + props.photos.length) % props.photos.length
}
/** Swiping sets the photo shown from where the strip stopped */
let t: ReturnType<typeof setTimeout> | undefined
function onScroll() {
  clearTimeout(t)
  t = setTimeout(() => {
    const el = strip.value
    if (!el || index.value == null) return
    const i = Math.round(el.scrollLeft / el.clientWidth)
    if (i !== index.value) index.value = i
  }, 120)
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'ArrowRight') { e.preventDefault(); go(1) }
  if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1) }
}
</script>

<template>
  <dialog ref="dialog" class="viewer" :aria-label="`${label}: photos`" @close="onClose" @keydown="onKey">
    <div class="viewer-top">
      <p class="text-sm font-semibold tabular-nums" aria-live="polite">{{ (index ?? 0) + 1 }} / {{ photos.length }}</p>
      <button type="button" class="viewer-btn" aria-label="Close" @click="index = null">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </div>
    <div ref="strip" class="viewer-strip" @scroll.passive="onScroll">
      <figure v-for="(p, i) in photos" :key="p.src + i" class="viewer-slide">
        <ProductPhoto :photo="p" sizes="100vw" :eager="i === index" always class="viewer-img" />
        <figcaption class="viewer-cap">{{ p.alt }}<span v-if="p.credit" class="block opacity-70">{{ p.credit }}</span></figcaption>
      </figure>
    </div>
    <button v-if="photos.length > 1" type="button" class="viewer-btn viewer-nav is-prev" aria-label="Previous photo" @click="go(-1)">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
    </button>
    <button v-if="photos.length > 1" type="button" class="viewer-btn viewer-nav is-next" aria-label="Next photo" @click="go(1)">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
    </button>
  </dialog>
</template>

<style scoped>
.viewer { width: 100vw; max-width: 100vw; height: 100dvh; max-height: 100dvh; margin: 0; padding: 0; border: 0; background: #111; color: #fff; }
.viewer::backdrop { background: rgb(0 0 0 / 0.9); }
.viewer[open] { display: flex; flex-direction: column; }
.viewer-top { display: flex; align-items: center; justify-content: space-between; padding: 0.75rem 1rem; }
.viewer-strip { flex: 1; display: flex; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; }
.viewer-strip::-webkit-scrollbar { display: none; }
.viewer-slide { flex: 0 0 100%; scroll-snap-align: center; display: flex; flex-direction: column; justify-content: center; margin: 0; min-height: 0; }
.viewer-slide :deep(.viewer-img), .viewer-slide :deep(img) { width: 100%; height: auto; max-height: calc(100dvh - 9rem); object-fit: contain; background: transparent; }
.viewer-cap { padding: 0.75rem 1rem 1rem; font-size: 0.875rem; text-align: center; }
.viewer-btn { display: grid; place-items: center; width: 2.75rem; height: 2.75rem; border-radius: 999px; background: rgb(255 255 255 / 0.14); color: #fff; }
.viewer-btn:hover { background: rgb(255 255 255 / 0.24); }
.viewer-btn:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
.viewer-nav { position: absolute; top: 50%; transform: translateY(-50%); }
.viewer-nav.is-prev { left: 0.75rem; }
.viewer-nav.is-next { right: 0.75rem; }
@media (hover: none) { .viewer-nav { display: none; } }
</style>
