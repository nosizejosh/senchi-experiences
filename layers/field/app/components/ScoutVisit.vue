<script setup lang="ts">
/** Log a visit (#1103, D443): what came of it, and a note. The time is when it is saved, signal or not */
import { PROSPECT_LIMITS, VISIT_OUTCOMES, type ProspectView, type VisitOutcome } from '../../shared/utils/scouts'

defineProps<{ prospect: ProspectView }>()
const emit = defineEmits<{ save: [outcome: VisitOutcome, note: string | null], close: [] }>()
const outcomes = Object.entries(VISIT_OUTCOMES) as Array<[VisitOutcome, { label: string }]>
const outcome = ref<VisitOutcome | ''>('')
const note = ref('')
const problem = ref('')
let saved = false
function save() {
  if (!outcome.value) { problem.value = 'Say what came of it.'; return }
  if (saved) return
  saved = true
  emit('save', outcome.value, note.value.trim() || null)
}
</script>

<template>
  <form class="page" novalidate @submit.prevent="save" @input="problem = ''">
    <header class="bar">
      <button type="button" class="icon" aria-label="Back" @click="emit('close')"><ScoutIcon name="back" /></button>
      <h1>Log a visit <span class="sub">{{ prospect.name }}</span></h1>
    </header>
    <fieldset>
      <legend>What came of it?</legend>
      <div class="choices">
        <label v-for="[key, o] in outcomes" :key="key" class="choice" :class="{ on: outcome === key }"><input v-model="outcome" type="radio" name="outcome" :value="key" class="sr-only">{{ o.label }}</label>
      </div>
    </fieldset>
    <label class="field is-top"><span>Note <span class="opt">if you want</span></span><textarea v-model="note" rows="4" :maxlength="PROSPECT_LIMITS.note" /></label>
    <div class="dock">
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <button type="submit" class="big">Save the visit</button>
    </div>
  </form>
</template>
