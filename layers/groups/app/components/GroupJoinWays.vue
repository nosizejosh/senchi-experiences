<script setup lang="ts">
/** Who can join a shared plan (#1130, D428): both ways, each with what it does, as two radio buttons the size of a thumb */
import { JOIN_WAYS, type JoinBy } from '../../shared/utils/joinWays'

defineProps<{ /** The one in force now, marked so when it is being changed */ now?: JoinBy | null, legend?: string }>()
const by = defineModel<JoinBy>({ required: true })
</script>

<template>
  <fieldset class="min-w-0">
    <legend class="mb-2 font-heading text-[1.0625rem] font-extrabold" :class="{ 'sr-only': !legend }">{{ legend || 'Who can join?' }}</legend>
    <div class="space-y-2.5">
      <label v-for="w in JOIN_WAYS" :key="w.value" class="way" :class="{ on: by === w.value }">
        <input v-model="by" type="radio" name="join-by" :value="w.value" :aria-describedby="`way-${w.value}`">
        <span class="min-w-0">
          <span class="block font-extrabold">{{ w.title }}<span v-if="now === w.value" class="now">On now</span></span>
          <span :id="`way-${w.value}`" class="mt-1 block text-sm font-normal">{{ w.words }}</span>
        </span>
      </label>
    </div>
  </fieldset>
</template>

<style scoped>
.way { display: flex; gap: 0.75rem; padding: 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: 18px; background: #fff; color: var(--ds-ink); cursor: pointer; }
.way.on { border-color: var(--theme-accent, var(--ds-primary)); box-shadow: inset 0 0 0 2px var(--theme-accent, var(--ds-primary)); }
.way input { flex: none; width: 1.5rem; height: 1.5rem; margin: 0; accent-color: var(--theme-accent, var(--ds-primary)); }
.way:has(input:focus-visible) { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
.now { display: inline-block; margin-left: 0.5rem; padding: 1px 8px; border-radius: 999px; background: var(--ds-calm); font-size: 0.75rem; font-weight: 700; }
</style>
