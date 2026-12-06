<script setup lang="ts">
/**
 * Data and motion (#113, D95): three switches for this phone, opened from
 * the footer. Light on data (drawings instead of photos, no clips, no
 * galleries), Less motion (pages change without moving) and Buzz when I tap
 * (Android only). Each follows the phone until the guest changes it; the
 * phone's own Less motion always wins. Saved in a cookie by useGuestPrefs.
 */
const open = defineModel<boolean>('open', { default: false })
const prefs = useGuestPrefs()
const dlg = ref<HTMLDialogElement | null>(null)
const opener = ref<HTMLElement | null>(null)

// What the phone says, read once the sheet is in the page
const phoneLess = ref(false)
const canBuzz = ref(true)
onMounted(() => {
  try {
    phoneLess.value = matchMedia('(prefers-reduced-motion: reduce)').matches
  }
  catch {
    phoneLess.value = false
  }
  canBuzz.value = typeof navigator.vibrate === 'function'
  if (open.value) show()
})
function show() {
  opener.value = document.activeElement as HTMLElement | null
  nextTick(() => { if (!dlg.value?.open) dlg.value?.showModal() })
}
watch(open, (o) => {
  if (o) show()
  else if (dlg.value?.open) dlg.value.close()
})
function onClose() {
  open.value = false
  opener.value?.focus?.()
}

const lessOn = computed(() => phoneLess.value || prefs.less.value)
const lightNote = computed(() => prefs.phoneSavesData.value ? 'Your phone\'s Data Saver is on, so this started on.' : 'On by itself when your phone\'s Data Saver is on.')
</script>

<template>
  <dialog ref="dlg" class="dm-sheet" aria-labelledby="dm-sheet-h" @close="onClose" @click.self="dlg?.close()">
    <div class="px-5 pb-7 pt-3">
      <div class="mx-auto mb-4 h-1 w-10 rounded-full bg-ds-line" aria-hidden="true" />
      <div class="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 id="dm-sheet-h" class="text-xl font-extrabold text-ds-ink">
            Data and motion
          </h2>
          <p class="mt-1 text-sm text-ds-ink-muted">
            Saved on this phone only.
          </p>
        </div>
        <button type="button" class="dm-close" aria-label="Close" @click="dlg?.close()">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>

      <div class="dm-row">
        <div>
          <h3 id="dm-light" class="dm-h">Light on data</h3>
          <p class="dm-p">Drawings instead of photos, no videos, no galleries. {{ lightNote }}</p>
        </div>
        <button type="button" class="dm-switch" role="switch" aria-labelledby="dm-light" :aria-checked="prefs.light.value" @click="prefs.set('light', !prefs.light.value)" />
      </div>

      <div class="dm-row">
        <div>
          <h3 id="dm-less" class="dm-h">Less motion</h3>
          <p class="dm-p">
            <template v-if="phoneLess">Your phone asks for less motion, so nothing here moves.</template>
            <template v-else>Pages change without moving. On by itself when your phone asks for less motion.</template>
          </p>
        </div>
        <button type="button" class="dm-switch" role="switch" aria-labelledby="dm-less" :aria-checked="lessOn" :disabled="phoneLess" @click="prefs.set('less', !prefs.less.value)" />
      </div>

      <div class="dm-row">
        <div>
          <h3 id="dm-buzz" class="dm-h">Buzz when I tap</h3>
          <p class="dm-p">
            <template v-if="canBuzz">A tiny buzz when you pick, keep or book. Never on quiet pages.</template>
            <template v-else>This phone doesn't let websites buzz (iPhones don't).</template>
          </p>
        </div>
        <button type="button" class="dm-switch" role="switch" aria-labelledby="dm-buzz" :aria-checked="canBuzz && prefs.buzz.value" :disabled="!canBuzz" @click="prefs.set('buzz', !prefs.buzz.value)" />
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.dm-sheet { width: 100%; max-width: 26rem; margin: auto auto 0; padding: 0; border: 0; border-radius: 24px 24px 0 0; background: var(--ds-surface-raised); color: var(--ds-ink); }
@media (min-width: 640px) { .dm-sheet { margin: auto; border-radius: 24px; } }
.dm-sheet::backdrop { background: rgb(34 34 34 / 0.4); }
.dm-close { display: grid; place-items: center; width: 44px; height: 44px; margin: -6px -10px 0 0; border-radius: 999px; color: var(--ds-ink); }
.dm-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; padding: 1rem 0; border-top: 1px solid var(--ds-line); }
.dm-h { font-size: 1rem; font-weight: 700; color: var(--ds-ink); }
.dm-p { margin-top: 0.25rem; font-size: 0.875rem; line-height: 1.4; color: var(--ds-ink-muted); }
.dm-switch { position: relative; flex: none; width: 52px; height: 32px; margin-top: 2px; border-radius: 999px; background: var(--ds-line-strong); }
.dm-switch::after { content: ""; position: absolute; left: 4px; top: 4px; width: 24px; height: 24px; border-radius: 50%; background: #fff; transition: left 160ms ease; }
.dm-switch[aria-checked="true"] { background: var(--ds-primary); }
.dm-switch[aria-checked="true"]::after { left: 24px; }
.dm-switch:disabled { opacity: 0.55; }
.dm-switch:focus-visible, .dm-close:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .dm-switch::after { transition: none; } }
</style>
