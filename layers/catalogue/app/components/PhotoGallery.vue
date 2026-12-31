<script setup lang="ts">
/**
 * A product's photos at a glance (#228). On a listing (variant "listing"):
 * from 768 px one large photo and up to four small ones beside it, with
 * "Show all N photos"; on phones a swipe strip with "1 / 5". In the planner's
 * stop sheet (variant "sheet"): a short swipe strip. Any photo opens the
 * full-screen PhotoViewer at that photo. With no photos, the slot shows
 * (the lake and the sun).
 */
type Photo = { src: string, alt: string, credit?: string }
// Light on data (#113): no gallery until the guest asks for the photos on this page
const prefs = useGuestPrefs()
const showAnyway = ref(false)
const hidden = computed(() => prefs.light.value && !showAnyway.value)
const props = withDefaults(defineProps<{ photos: Photo[], label: string, variant?: 'listing' | 'sheet' }>(), { variant: 'listing' })
const open = ref<number | null>(null)
const viewerUsed = ref(false)
watch(open, (i) => { if (i != null) viewerUsed.value = true })
const strip = ref<HTMLDivElement | null>(null)
const at = ref(0)
const onScroll = () => {
  const el = strip.value
  // Slides are the strip's width on a listing, narrower in the sheet; step by one slide and its gap
  const first = el?.firstElementChild as HTMLElement | null
  if (el && first) at.value = Math.min(props.photos.length - 1, Math.round(el.scrollLeft / Math.max(1, first.offsetWidth + parseFloat(getComputedStyle(first).marginRight || '0'))))
}
/** One hint for both layouts: each layout's first photo is fetched even where the other shows, so they must ask for the same file */
const COVER_SIZES = '(min-width: 768px) 32rem, calc(100vw - 2rem)'
/**
 * The slides after the first wait until the page has loaded, or the strip is
 * touched: the browser counts them as nearly in view and fetched them beside
 * the cover, which then painted late on a slow phone (#744)
 */
const rest = ref(false)
onMounted(() => {
  const go = () => { rest.value = true }
  if (document.readyState === 'complete') go()
  else window.addEventListener('load', go, { once: true })
  onBeforeUnmount(() => window.removeEventListener('load', go))
})
/** Laptop grid: how many small photos beside the large one */
const side = computed(() => props.photos.slice(1, 5))
</script>

<template>
  <div class="gallery" :class="`is-${variant}`">
    <template v-if="photos.length && !hidden">
      <!-- Laptops: one large, up to four small (listing only) -->
      <div v-if="variant === 'listing'" class="grid-wide" :class="`has-${Math.min(photos.length, 5)}`">
        <button type="button" class="tile is-main" :aria-label="`Open photo 1 of ${photos.length}: ${photos[0]!.alt}`" @click="open = 0">
          <ProductPhoto :always="showAnyway" :photo="photos[0]" :sizes="COVER_SIZES" eager decorative />
        </button>
        <button v-for="(p, i) in side" :key="p.src + i" type="button" class="tile" :aria-label="`Open photo ${i + 2} of ${photos.length}: ${p.alt}`" @click="open = i + 1">
          <ProductPhoto :always="showAnyway" :photo="p" sizes="16rem" decorative />
        </button>
        <button v-if="photos.length > 1" type="button" class="show-all" @click="open = 0">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>
          Show all {{ photos.length }} photos
        </button>
      </div>
      <!-- Phones, and the planner's sheet: a swipe strip -->
      <div class="strip-wrap">
        <div ref="strip" class="strip" @scroll.passive="onScroll" @pointerdown.passive="rest = true" @focusin="rest = true">
          <button v-for="(p, i) in photos" :key="p.src + i" type="button" class="slide" :aria-label="`Open photo ${i + 1} of ${photos.length}: ${p.alt}`" @click="open = i">
            <ProductPhoto v-if="i === 0 || rest" :always="showAnyway" :photo="p" :sizes="variant === 'sheet' ? '(min-width: 640px) 36rem, 100vw' : COVER_SIZES" :eager="i === 0" decorative />
          </button>
        </div>
        <span v-if="photos.length > 1" class="count" aria-hidden="true">{{ at + 1 }} / {{ photos.length }}</span>
      </div>
      <!-- Loaded when a photo is first tapped, then kept (#243) -->
      <LazyPhotoViewer v-if="viewerUsed" v-model:index="open" :photos="photos" :label="label" />
    </template>
    <div v-else class="empty">
      <slot />
      <button v-if="photos.length" type="button" class="light-note" @click="showAnyway = true">
        Photos are off to save data. <span class="underline underline-offset-2">Show {{ photos.length === 1 ? 'the photo' : `${photos.length} photos` }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.tile, .slide { position: relative; display: block; overflow: hidden; background: var(--ds-surface-muted); }
.tile:focus-visible, .slide:focus-visible, .show-all:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: -3px; }
.tile :deep(img), .slide :deep(img) { transition: transform 0.3s ease, filter 0.2s; }
.tile:hover :deep(img) { transform: scale(1.03); filter: brightness(0.94); }

/* Listing, laptops */
.grid-wide { display: none; position: relative; }
@media (min-width: 768px) {
  .is-listing .grid-wide { display: grid; gap: 0.5rem; height: 26rem; grid-template-columns: 2fr 1fr 1fr; grid-template-rows: 1fr 1fr; border-radius: var(--ds-radius-xl); overflow: hidden; }
  .is-listing .grid-wide .is-main { grid-row: 1 / 3; }
  .is-listing .grid-wide.has-1 { grid-template-columns: 1fr; }
  .is-listing .grid-wide.has-2 { grid-template-columns: 2fr 1fr; }
  .is-listing .grid-wide.has-2 .tile:not(.is-main) { grid-row: 1 / 3; }
  .is-listing .grid-wide.has-3 { grid-template-columns: 2fr 1fr; }
  .is-listing .grid-wide.has-4 .tile:nth-child(2) { grid-column: 2; grid-row: 1; }
  .is-listing .grid-wide.has-4 .tile:nth-child(3) { grid-column: 2; grid-row: 2; }
  .is-listing .grid-wide.has-4 .tile:nth-child(4) { grid-column: 3; grid-row: 1 / 3; }
  .is-listing .strip-wrap { display: none; }
}
.show-all { position: absolute; right: 1rem; bottom: 1rem; display: inline-flex; align-items: center; gap: 0.5rem; padding: 0.5rem 0.875rem; border: 1px solid var(--ds-ink); border-radius: var(--ds-radius-m); background: var(--ds-surface-raised, #fff); font-size: 0.875rem; font-weight: 700; color: var(--ds-ink); }

/* Swipe strip */
.strip-wrap { position: relative; }
.strip { display: flex; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; border-radius: var(--ds-radius-xl); }
.strip::-webkit-scrollbar { display: none; }
.slide { flex: 0 0 100%; scroll-snap-align: start; aspect-ratio: 4 / 3; }
.is-sheet .slide { flex-basis: 86%; aspect-ratio: 16 / 10; margin-right: 0.5rem; border-radius: var(--ds-radius-l); }
.is-sheet .strip { border-radius: 0; }
.is-sheet .slide:only-child { flex-basis: 100%; margin-right: 0; }
.count { position: absolute; right: 0.75rem; bottom: 0.75rem; padding: 0.25rem 0.625rem; border-radius: 999px; background: rgb(17 17 17 / 0.7); color: #fff; font-size: 0.8125rem; font-weight: 700; font-variant-numeric: tabular-nums; }
.light-note { position: absolute; left: 0.75rem; right: 0.75rem; bottom: 0.75rem; z-index: 1; min-height: 44px; padding: 0.5rem 0.875rem; border-radius: var(--ds-radius-m); background: var(--ds-surface-raised); color: var(--ds-ink); font-size: 0.875rem; font-weight: 600; text-align: left; }
.empty { position: relative; aspect-ratio: 16 / 9; overflow: hidden; border-radius: var(--ds-radius-xl); background: var(--ds-calm); }
@media (prefers-reduced-motion: reduce) { .tile :deep(img), .slide :deep(img) { transition: none; } .tile:hover :deep(img) { transform: none; } }
</style>
