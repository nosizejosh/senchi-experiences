<script setup lang="ts">
/** The Supply desk's draft of a listing from the partner's words (#1104, D457): read beside those words, and put in the form only by a tap. Nothing here saves anything */
import type { ListingDraft } from '../../shared/utils/packReading'
import type { VerifyPage } from '../../server/utils/verify'

const props = defineProps<{ page: VerifyPage, /** Someone wrote in the form since */ typed: boolean }>()
const emit = defineEmits<{ use: [draft: ListingDraft] }>()
const { send, busy } = useVerifySend()
const l = computed(() => props.page.listing!)
const words = computed(() => props.page.pack.words)
const why = ref('')
const ask = () => send('draft', 'draft', { method: 'POST', body: {} }, (a) => {
  why.value = typeof a.why === 'string' ? `${a.why}${a.task ? ' It is a task in System → AI desks too.' : ''}` : ''
  return why.value ? 'No draft this time' : 'A draft to read'
})
const parts = computed(() => l.value.draft
  ? [['Name', l.value.draft.title], ['What guests do', l.value.draft.what], ['Also included', l.value.draft.included.join('\n')], ['What to bring', l.value.draft.bring.join('\n')]].filter(([, v]) => v) as [string, string][]
  : [])
</script>

<template>
  <section class="space-y-3 rounded-lg border border-default p-4" aria-labelledby="draft-h">
    <h3 id="draft-h" class="font-medium text-highlighted">A draft from their words</h3>
    <p v-if="!words" class="text-sm text-muted">The scout didn't write down what the partner said, so there is nothing to draft from. Write it yourself below.</p>
    <template v-else>
      <details class="text-sm"><summary class="cursor-pointer">What the partner said</summary><p class="mt-2 whitespace-pre-line break-words text-highlighted">{{ words }}</p></details>
      <template v-if="l.draft">
        <dl class="space-y-2 text-sm"><div v-for="[label, value] in parts" :key="label"><dt class="text-muted">{{ label }}</dt><dd class="whitespace-pre-line break-words text-highlighted">{{ value }}</dd></div></dl>
        <p v-if="!parts.length" class="text-sm text-highlighted">There was too little to write from.</p>
        <UAlert v-if="l.draft.check || l.draft.look.length" color="warning" variant="subtle" title="Look at these first">
          <template #description><ul class="list-disc space-y-1 pl-4"><li v-if="l.draft.check">{{ l.draft.check }}</li><li v-for="x in l.draft.look" :key="x">{{ x }}</li></ul></template>
        </UAlert>
      </template>
      <UAlert v-if="why || l.deskOff" color="neutral" variant="subtle" :title="why || `The Supply desk can't draft now. ${l.deskOff}`" />
      <div class="flex flex-wrap gap-2">
        <UButton v-if="parts.length" :label="typed ? 'Replace what you wrote with it' : 'Put it in the form'" @click="emit('use', l.draft!)" />
        <UButton v-if="!l.deskOff" :label="l.draft ? 'Draft it again' : 'Draft it'" color="neutral" variant="subtle" :loading="busy === 'draft'" @click="ask" />
      </div>
      <p class="text-xs text-muted">Written by AI from their words alone. It is a suggestion: check it and change it. The price, days and places stay the pack's.</p>
    </template>
  </section>
</template>
