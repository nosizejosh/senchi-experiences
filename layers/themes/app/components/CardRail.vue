<script setup lang="ts">
/**
 * A row of cards (#225): four across on laptops, a swipe row with snap on
 * phones and tablets. No browser scrollbar anywhere; when the cards don't
 * all fit, round arrow buttons scroll a card at a time and dots show where
 * you are (decorative: the arrows and swipe do the work, and every card is
 * in the tab order). The cards go in the default slot as <li> elements.
 */
const props = withDefaults(defineProps<{ label: string, count: number }>(), {})
const rail = ref<HTMLUListElement | null>(null)
const pages = ref(1)
const page = ref(0)
const canBack = ref(false)
const canNext = ref(false)

function measure() {
  const el = rail.value
  if (!el) return
  const max = el.scrollWidth - el.clientWidth
  canBack.value = el.scrollLeft > 4
  canNext.value = el.scrollLeft < max - 4
  pages.value = max > 4 ? Math.ceil(el.scrollWidth / el.clientWidth) : 1
  page.value = max > 4 ? Math.min(pages.value - 1, Math.round((el.scrollLeft / max) * (pages.value - 1))) : 0
}
/** One card's width plus the gap */
function step(dir: 1 | -1) {
  const el = rail.value
  const card = el?.querySelector('li')
  if (!el || !card) return
  const gap = Number.parseFloat(getComputedStyle(el).columnGap || '16') || 16
  el.scrollBy({ left: dir * (card.getBoundingClientRect().width + gap), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}
let ro: ResizeObserver | undefined
onMounted(() => {
  measure()
  ro = new ResizeObserver(measure)
  if (rail.value) ro.observe(rail.value)
})
onBeforeUnmount(() => ro?.disconnect())
watch(() => props.count, () => nextTick(measure))
/** Back to the first card, for when the order changes (#131: closest first) */
function toStart() {
  rail.value?.scrollTo({ left: 0 })
  nextTick(measure)
}
defineExpose({ toStart })
</script>

<template>
  <div class="relative">
    <div v-if="canBack || canNext" class="rail-arrows" role="group" :aria-label="`Scroll ${label}`">
      <button v-show="canBack" type="button" class="rail-btn is-back" aria-label="Back" @click="step(-1)">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
      </button>
      <button v-show="canNext" type="button" class="rail-btn is-next" aria-label="More" @click="step(1)">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
      </button>
    </div>
    <!-- scroll-px matches px, or snap-start pulls the first card to the screen edge (#180) -->
    <ul ref="rail" class="rail" :aria-label="label" @scroll.passive="measure">
      <slot />
    </ul>
    <div v-if="pages > 1" class="rail-dots" aria-hidden="true">
      <span v-for="i in pages" :key="i" class="rail-dot" :class="{ 'is-on': i - 1 === page }" />
    </div>
  </div>
</template>

<style scoped>
.rail { display: flex; gap: 1rem; overflow-x: auto; scroll-snap-type: x mandatory; scroll-padding: 0 1rem; padding: 0 1rem 0.25rem; scrollbar-width: none; }
.rail::-webkit-scrollbar { display: none; }
.rail > :slotted(li) { flex: 0 0 16rem; scroll-snap-align: start; }
/* Laptops: four across, exactly filling the row */
@media (min-width: 1024px) {
  .rail > :slotted(li) { flex-basis: calc((100% - 3rem) / 4); }
}
.rail-arrows { display: none; }
/* Arrows over the photos' edges, on devices with a mouse; touch swipes */
@media (hover: hover) {
  .rail-arrows { display: block; }
  .rail-btn { position: absolute; z-index: 1; top: calc(var(--rail-arrow-y, 5.5rem) - 1.25rem); display: grid; place-items: center; width: 2.5rem; height: 2.5rem; border: 1px solid var(--ds-line); border-radius: 999px; background: var(--ds-surface-raised, #fff); color: var(--ds-ink); box-shadow: var(--ds-shadow-float, 0 4px 12px rgb(34 34 34 / 0.12)); }
  .rail-btn.is-back { left: 0.25rem; }
  .rail-btn.is-next { right: 0.25rem; }
}
.rail-btn:focus-visible { outline: 2px solid var(--ds-ink); outline-offset: 2px; }
.rail-dots { display: flex; justify-content: center; gap: 6px; margin-top: 0.75rem; }
.rail-dot { width: 6px; height: 6px; border-radius: 999px; background: var(--ds-line-strong, #ccc); transition: width 0.2s, background-color 0.2s; }
.rail-dot.is-on { width: 18px; background: var(--ds-ink); }
@media (prefers-reduced-motion: reduce) { .rail-dot { transition: none; } }
</style>
