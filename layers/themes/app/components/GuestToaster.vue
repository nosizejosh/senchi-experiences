<script setup lang="ts">
import type { GuestToastAction } from '../composables/useGuestToast'

/**
 * The guest pages' toast (#243): bottom of the screen on phones, bottom
 * right on laptops, read out politely by screen readers. It waits while a
 * pointer or keyboard focus is on it, so an action can always be reached.
 * An action closes the toast after it runs. useGuestToast() adds them.
 */
const { current, remove } = useGuestToast()
const holding = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

function arm() {
  clearTimeout(timer)
  const t = current.value
  if (t && !holding.value && t.duration) timer = setTimeout(() => remove(t.id), t.duration)
}
watch(current, arm)
watch(holding, arm)
onBeforeUnmount(() => clearTimeout(timer))

function run(a: GuestToastAction) {
  a.onClick()
  remove(current.value?.id)
}
function onFocusOut(e: FocusEvent) {
  if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) holding.value = false
}
</script>

<template>
  <div class="toaster" role="status" aria-live="polite" aria-atomic="true">
    <Transition name="rise">
      <div
        v-if="current"
        :key="current.id"
        class="toast"
        :class="{ 'is-warning': current.tone === 'warning' }"
        @pointerenter="holding = true"
        @pointerleave="holding = false"
        @focusin="holding = true"
        @focusout="onFocusOut"
        @keydown.esc="remove(current.id)"
      >
        <p class="toast-title">{{ current.title }}</p>
        <div class="toast-actions">
          <button v-for="a in current.actions ?? []" :key="a.label" type="button" class="toast-btn" :class="{ 'is-main': a.main }" @click="run(a)">{{ a.label }}</button>
          <button type="button" class="toast-close" aria-label="Close" @click="remove(current.id)">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" /></svg>
          </button>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.toaster { position: fixed; z-index: 55; left: 1rem; right: 1rem; bottom: calc(1rem + env(safe-area-inset-bottom)); pointer-events: none; display: flex; justify-content: center; }
@media (min-width: 768px) { .toaster { left: auto; right: 1.5rem; } }
.toast { pointer-events: auto; width: 100%; max-width: 24rem; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.25rem 0.75rem; padding: 0.625rem 0.5rem 0.625rem 1rem; border-radius: 16px; background: #222; color: #fff; box-shadow: 0 10px 30px rgb(0 0 0 / 0.25); }
.toast.is-warning { border-left: 4px solid #f5b83d; }
.toast-title { font-size: 0.875rem; font-weight: 600; flex: 1 1 10rem; }
.toast-actions { display: flex; align-items: center; gap: 0.25rem; margin-left: auto; }
.toast-btn { min-height: 44px; padding: 0 0.875rem; border-radius: 999px; font-size: 0.875rem; font-weight: 700; color: #fff; border: 1px solid rgb(255 255 255 / 0.35); }
.toast-btn.is-main { background: #fff; color: #222; border-color: #fff; }
.toast-close { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 999px; color: #fff; }
.toast-close svg { width: 1.125rem; height: 1.125rem; stroke: currentColor; stroke-width: 2; fill: none; stroke-linecap: round; }
.toast-btn:focus-visible, .toast-close:focus-visible { outline: 3px solid #8ab4f8; outline-offset: 2px; }
.rise-enter-active, .rise-leave-active { transition: transform 0.2s ease, opacity 0.2s ease; }
.rise-enter-from, .rise-leave-to { transform: translateY(1rem); opacity: 0; }
@media (prefers-reduced-motion: reduce) { .rise-enter-active, .rise-leave-active { transition: none; } }
</style>
