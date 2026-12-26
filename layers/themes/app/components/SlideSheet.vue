<script setup lang="ts">
/**
 * The slide-up sheet (#827, D351): one component for everything that opens
 * over a guest page and leaves it as it was. A browser `<dialog>` opened with
 * showModal(), so focus stays inside, the page behind is inert and Escape (or
 * a phone's Back) closes it; closing also by the Close button, a tap on the
 * page behind, or pulling the handle down. Focus goes back to what opened it.
 * Use it as a Lazy component behind a v-if: its code loads with the first tap.
 *
 *   <LazySlideSheet v-if="open" labelledby="my-heading" @close="open = false">
 *
 * `#top` is the heading beside Close, `#foot` stays put under what scrolls.
 */
defineProps<{
  /** The id of the element that names it: the reply, or its heading */
  labelledby: string
}>()
const emit = defineEmits<{ close: [] }>()

const dlg = ref<HTMLDialogElement | null>(null)
const pulled = ref(0)
const pulling = ref(false)
const leaving = ref(false)
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches || 'lessMotion' in document.documentElement.dataset

onMounted(() => dlg.value?.showModal())

/** Slides away, then closes; at once for a guest who wants less motion */
function close() {
  const el = dlg.value
  if (!el?.open || leaving.value) return
  if (still()) return el.close()
  leaving.value = true
  const done = () => { if (el.open) el.close() }
  el.addEventListener('transitionend', (e) => { if (e.target === el) done() })
  // A transition that never runs (the tab was hidden) must not leave the sheet up
  setTimeout(done, 320)
}
/* Escape and Back slide it away too. A second Escape can't be held back, and closes at once */
function onCancel(e: Event) {
  if (e.target !== dlg.value) return
  if (e.cancelable && !leaving.value) {
    e.preventDefault()
    close()
  }
}

/* Pulling the handle: the sheet follows the finger, and goes when it's pulled far or fast enough */
let from = 0
let at = 0
function down(e: PointerEvent) {
  if ((e.target as Element).closest('button, a, input, textarea')) return
  from = e.clientY
  at = e.timeStamp
  pulling.value = true
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if (pulling.value) pulled.value = Math.max(0, e.clientY - from)
}
function up(e: PointerEvent) {
  if (!pulling.value) return
  pulling.value = false
  const far = pulled.value
  const fast = far / Math.max(1, e.timeStamp - at) > 0.5 && far > 24
  if (e.type === 'pointerup' && (far > 110 || fast)) close()
  if (!leaving.value) pulled.value = 0
}
defineExpose({ close })
</script>

<template>
  <dialog
    ref="dlg"
    class="slide-sheet"
    :class="{ 'is-pulling': pulling, 'is-leaving': leaving }"
    :style="pulled && !leaving ? { transform: `translateY(${pulled}px)` } : undefined"
    :aria-labelledby="labelledby"
    aria-modal="true"
    @close="emit('close')"
    @cancel="onCancel"
    @click.self="close()"
  >
    <div class="sheet-in">
      <div class="sheet-top" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up">
        <span class="sheet-grab" aria-hidden="true" />
        <div class="sheet-head">
          <div class="min-w-0 flex-1"><slot name="top" /></div>
          <button type="button" class="sheet-x" aria-label="Close" @click="close()">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
      </div>
      <div class="sheet-body"><slot /></div>
      <div v-if="$slots.foot" class="sheet-foot"><slot name="foot" /></div>
    </div>
  </dialog>
</template>

<style scoped>
.slide-sheet {
  width: 100%; max-width: 28rem; max-height: 95dvh; margin: auto auto 0; padding: 0; overflow: hidden;
  border: 0; border-radius: var(--ds-radius-xl) var(--ds-radius-xl) 0 0; background: var(--ds-surface-raised); color: var(--ds-ink);
  box-shadow: 0 -4px 16px rgb(34 34 34 / 0.12); font-family: var(--ds-font-sans);
  transition: transform 260ms cubic-bezier(0.22, 0.61, 0.36, 1);
}
.slide-sheet[open] { animation: sheet-up 300ms cubic-bezier(0.22, 0.61, 0.36, 1); }
.slide-sheet::backdrop { background: rgb(34 34 34 / 0.46); transition: opacity 260ms ease; }
.slide-sheet[open]::backdrop { animation: sheet-dim 300ms ease; }
.slide-sheet.is-pulling { transition: none; }
.slide-sheet.is-leaving { transform: translateY(100%); }
.slide-sheet.is-leaving::backdrop { opacity: 0; }
.sheet-in { display: flex; flex-direction: column; max-height: 95dvh; }
.sheet-top { flex: none; touch-action: none; cursor: grab; }
.sheet-grab { display: block; width: 40px; height: 5px; margin: 10px auto 2px; border-radius: 999px; background: #b5b5b5; }
.sheet-head { display: flex; align-items: center; padding: 0 0.5rem 0 1.25rem; }
.sheet-x { display: grid; flex: none; place-items: center; width: 48px; height: 48px; border-radius: 999px; color: var(--ds-ink); }
.sheet-x:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: -4px; }
/* Room at the top for a focus ring, which scrolling would cut off */
.sheet-body { flex: 1 1 auto; padding-top: 3px; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.sheet-foot { flex: none; padding: 0.75rem 1rem max(1.25rem, env(safe-area-inset-bottom)); border-top: 1px solid var(--ds-line); background: var(--ds-surface-raised); }
/* On a laptop it still rises from the bottom, to the middle */
@media (min-width: 768px) {
  .slide-sheet { margin: auto; max-height: 90dvh; border-radius: var(--ds-radius-xl); }
  .sheet-in { max-height: 90dvh; }
  .slide-sheet.is-leaving { transform: translateY(100vh); }
}
@keyframes sheet-up { from { transform: translateY(100%); } }
@keyframes sheet-dim { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) {
  .slide-sheet, .slide-sheet::backdrop { transition: none; }
  .slide-sheet[open], .slide-sheet[open]::backdrop { animation: none; }
}
:global(html[data-less-motion] .slide-sheet), :global(html[data-less-motion] .slide-sheet::backdrop) { animation: none !important; transition: none !important; }
/* The page behind doesn't scroll under a finger while a sheet is up */
@media (hover: none) { :global(html:has(.slide-sheet[open])) { overflow: hidden; } }
</style>
