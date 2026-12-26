<script setup lang="ts">
/**
 * Block or report (canvas "People around, safe", #982): from any message or
 * the top of the chat. Reporting blocks too. The words never say more than
 * happens: they aren't told, and they are hidden until a person has read it.
 */
import { REPORT_REASONS, type ReportReason } from '../../shared/utils/aroundChat'

const props = defineProps<{ name: string, /** From one message, else the whole chat */ message: string | null, /** Closed already: there is nobody left to block */ closed: boolean, busy: boolean }>()
const emit = defineEmits<{ close: [], report: [ReportReason], block: [] }>()
const why = ref<ReportReason | ''>('')
const missing = ref(false)
function send() {
  missing.value = !why.value
  if (why.value) emit('report', why.value)
}
</script>

<template>
  <LazySlideSheet labelledby="ar-report" @close="emit('close')">
    <template #top>
      <h2 id="ar-report" class="font-heading text-xl font-extrabold">What happened?</h2>
      <p class="mt-0.5 text-sm">{{ props.name }} isn't told who reported this.</p>
    </template>
    <form class="px-5 pb-6 pt-1" novalidate @submit.prevent="send">
      <fieldset :aria-describedby="missing ? 'ar-why-missing' : undefined">
        <legend class="sr-only">What happened?</legend>
        <label v-for="(words, key) in REPORT_REASONS" :key="key" class="pick"><input v-model="why" type="radio" name="ar-why" :value="key">{{ words }}</label>
      </fieldset>
      <p v-if="missing" id="ar-why-missing" class="mt-3 font-bold text-ds-danger" role="alert">Choose what happened, or just block.</p>
      <button type="submit" class="main mt-4" :disabled="busy">{{ closed ? 'Report' : 'Report and block' }}</button>
      <button v-if="!closed" type="button" class="second mt-2" :disabled="busy" @click="emit('block')">Just block</button>
      <p class="mt-3 text-sm">A person here reads the whole chat when you report it{{ message ? ', and sees which message it was' : '' }}. In danger now? Call <a href="tel:112" class="font-bold underline">112</a>, Ghana's emergency number.</p>
    </form>
  </LazySlideSheet>
</template>

<style scoped>
.pick { display: flex; align-items: center; gap: 0.75rem; min-height: 48px; border-bottom: 1px solid var(--ds-line); cursor: pointer; }
.pick input { flex: none; width: 1.25rem; height: 1.25rem; accent-color: var(--ds-primary); }
.main { width: 100%; min-height: 52px; border-radius: 999px; background: var(--ds-primary); color: var(--ds-on-primary); font-weight: 800; }
.main:disabled { background: var(--ds-surface-muted); color: var(--ds-ink-muted); }
.second { width: 100%; min-height: 48px; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; color: var(--ds-ink); font-weight: 700; }
button:focus-visible, input:focus-visible, a:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
