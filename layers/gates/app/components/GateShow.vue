<script setup lang="ts">
/** The photo filling the screen, to hold up to somebody at the roadside (#1307, design D): the words are written for them to read. Loads with the first tap; opens and closes like any dialog */
import { gateShowWords, type GateView } from '../../shared/utils/gate'

defineProps<{ gate: GateView }>()
const emit = defineEmits<{ close: [] }>()
const dlg = ref<HTMLDialogElement | null>(null)
const offline = ref(false)
onMounted(() => {
  dlg.value?.showModal()
  offline.value = !navigator.onLine
})
</script>

<template>
  <dialog ref="dlg" class="gs" aria-labelledby="gate-show-h" @close="emit('close')">
    <p v-if="offline" class="gs-net" role="status"><b>No signal.</b> This page is kept on your phone.</p>
    <div class="gs-pic">
      <span class="gs-frame">
        <img v-if="gate.photo" :src="gate.photo.large" alt="The gate">
        <span v-if="gate.photo?.spot" class="gs-ring" aria-hidden="true" :style="{ left: `${gate.photo.spot.x}%`, top: `${gate.photo.spot.y}%` }" />
      </span>
      <button type="button" class="gs-close" @click="dlg?.close()">Close</button>
    </div>
    <div class="gs-words">
      <h2 id="gate-show-h">I'm looking for this gate</h2>
      <p v-if="gateShowWords(gate)">{{ gateShowWords(gate) }}</p>
      <slot />
    </div>
  </dialog>
</template>

<style scoped>
.gs { width: 100vw; max-width: none; height: 100dvh; max-height: none; margin: 0; padding: 0; border: 0; flex-direction: column; background: var(--ds-surface); color: var(--ds-ink); }
.gs[open] { display: flex; }
.gs-net { padding: 0.75rem 1rem; background: #222; color: #fff; font-size: 0.875rem; }
.gs-pic { position: relative; flex: 1; min-height: 0; display: grid; place-items: center; overflow: hidden; background: #222; }
.gs-frame { position: relative; display: inline-block; max-width: 100%; max-height: 100%; line-height: 0; }
.gs-frame img { display: block; max-width: 100vw; max-height: calc(100dvh - 13rem); }
.gs-ring { position: absolute; width: 34%; aspect-ratio: 1; transform: translate(-50%, -50%); border: 3px solid #fff; border-radius: 50%; box-shadow: 0 0 0 2px rgb(34 34 34 / 0.55), inset 0 0 0 2px rgb(34 34 34 / 0.35); }
.gs-close { position: absolute; top: 0.875rem; right: 0.875rem; min-height: 2.75rem; padding: 0 1rem; border-radius: 999px; background: #fff; color: #222; font-size: 0.9375rem; font-weight: 800; }
.gs-close:focus-visible { outline: 3px solid var(--ds-focus); outline-offset: 2px; }
.gs-words { padding: 1.125rem 1rem calc(1.25rem + env(safe-area-inset-bottom)); }
.gs-words h2 { font-size: 1.75rem; font-weight: 800; line-height: 1.15; letter-spacing: -0.025em; }
.gs-words p { margin-top: 0.375rem; font-size: 1.125rem; font-weight: 600; line-height: 1.4; }
</style>
