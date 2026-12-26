<script setup lang="ts">
/**
 * Adding the app from the browser's own menu (#96, #980): on iPhone and iPad
 * three pictured steps, since only the Share menu can do it; `how="menu"` for
 * another phone whose browser hasn't offered to install it. `address` is what the icon should
 * open on: the page's address becomes it while the steps show, because an
 * iPhone's icon opens the address it was added from (docs/code/28-guest-app.md).
 */
const props = withDefaults(defineProps<{ how?: 'iphone' | 'menu', address?: string }>(), { how: 'iphone', address: undefined })
const emit = defineEmits<{ close: [] }>()
const sheet = ref<HTMLDialogElement | null>(null)
let was = ''
onMounted(() => {
  sheet.value?.showModal()
  if (!props.address) return
  was = location.pathname + location.search + location.hash
  history.replaceState(history.state, '', props.address)
})
function putBack() {
  if (was) history.replaceState(history.state, '', was)
  was = ''
}
function closed() {
  putBack()
  emit('close')
}
onBeforeUnmount(putBack)
</script>

<template>
  <dialog ref="sheet" class="steps" aria-labelledby="steps-h" @click.self="sheet?.close()" @close="closed">
    <div class="p-5">
      <h2 id="steps-h" class="font-heading text-xl font-extrabold">{{ how === 'menu' ? 'Two taps in your browser' : 'Three taps on iPhone' }}</h2>
      <p class="mt-0.5 text-sm text-ds-ink-muted">{{ how === 'menu' ? 'The button is in your browser\'s menu.' : 'Apple keeps the button in Safari\'s menu.' }}</p>
      <ol v-if="how === 'menu'" class="steps-list">
        <li>
          <span class="n" aria-hidden="true">1</span>
          <div>
            <p>Open the menu, in Chrome at the top right</p>
            <span class="key"><svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" role="img" aria-label="the three dots"><circle cx="12" cy="5" r="2.2" /><circle cx="12" cy="12" r="2.2" /><circle cx="12" cy="19" r="2.2" /></svg></span>
          </div>
        </li>
        <li>
          <span class="n" aria-hidden="true">2</span>
          <div>
            <p>Tap this, or Install app, then Install</p>
            <span class="key">Add to Home screen</span>
          </div>
        </li>
      </ol>
      <ol v-else class="steps-list">
        <li>
          <span class="n" aria-hidden="true">1</span>
          <div>
            <p>Next to the address bar, tap</p>
            <span class="key"><svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" role="img" aria-label="the three dots"><circle cx="5" cy="12" r="2.2" /><circle cx="12" cy="12" r="2.2" /><circle cx="19" cy="12" r="2.2" /></svg></span>
          </div>
        </li>
        <li>
          <span class="n" aria-hidden="true">2</span>
          <div>
            <p>Then tap</p>
            <span class="key">Share<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2" /></svg></span>
          </div>
        </li>
        <li>
          <span class="n" aria-hidden="true">3</span>
          <div>
            <p>Scroll down, tap this, then Add</p>
            <span class="key">Add to Home Screen<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="4" /><path d="M12 8v8M8 12h8" /></svg></span>
          </div>
        </li>
      </ol>
      <p v-if="how === 'iphone'" class="mt-3 text-sm text-ds-ink-muted">On an older iPhone, Share is at the bottom of the screen. Leave Open as Web App on.</p>
      <button type="button" class="got" @click="sheet?.close()">Got it</button>
    </div>
  </dialog>
</template>

<style scoped>
.steps { width: 100%; max-width: 26rem; margin: auto auto 0; padding: 0; border: 0; border-radius: 24px 24px 0 0; background: #fff; color: var(--ds-ink); }
@media (min-width: 640px) { .steps { margin: auto; border-radius: 24px; } }
.steps::backdrop { background: rgb(34 34 34 / 0.4); }
.steps-list { display: flex; flex-direction: column; gap: 1rem; margin-top: 1rem; padding: 1rem; border-radius: 20px; background: var(--ds-surface-tint); }
.steps-list li { display: flex; gap: 0.875rem; font-weight: 700; }
.n { flex: none; display: grid; place-items: center; width: 2rem; height: 2rem; border-radius: 999px; background: var(--ds-ink); color: #fff; font-size: 0.9375rem; font-weight: 800; }
.key { display: inline-flex; align-items: center; gap: 0.625rem; min-height: 2.75rem; margin-top: 0.5rem; padding: 0 1rem; border: 1px solid var(--ds-line); border-radius: 12px; background: #fff; font-size: 0.9375rem; font-weight: 600; }
.got { width: 100%; min-height: 3rem; margin-top: 1rem; border-radius: 999px; background: var(--ds-primary); color: var(--ds-on-primary); font-weight: 800; }
.got:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
