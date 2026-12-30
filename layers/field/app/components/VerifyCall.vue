<script setup lang="ts">
/** The call (#1106, D456): what to say, the pack's own answers to read out, and a yes or a no to each point. One no sends the pack back */
import { CALL_KEYS, CALL_POINTS, VERIFY_LIMITS, type CallPoint } from '../../shared/utils/verify'
import type { VerifyPage } from '../../server/utils/verify'

defineProps<{ page: VerifyPage }>()
const { send, busy } = useVerifySend()
const points = reactive<Record<CallPoint, boolean | null>>({ rates: null, days: null, agreed: null })
const note = ref('')
const left = computed(() => CALL_KEYS.filter(k => points[k] === null).length)
const failed = computed(() => CALL_KEYS.filter(k => points[k] === false))
const isPoint = (k: string): k is CallPoint => (CALL_KEYS as string[]).includes(k)
const nobody = () => send('nobody', 'call', { method: 'POST', body: { answered: false } }, 'Written down. It stays in the queue')
const save = () => send('call', 'call', { method: 'POST', body: { answered: true, points: { ...points }, note: note.value } }, failed.value.length ? 'Sent back to the scout' : 'The call passed. Book the test next')
</script>

<template>
  <UCard>
    <template #header>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="font-semibold text-highlighted">Ring them</h2>
        <AtlasContact v-if="page.hasContact" :url="`/api/admin/scouts/prospects/${page.prospectId}/contact`" :name="page.name" />
        <p v-else class="text-sm text-error">No name or number. Send it back for one.</p>
      </div>
      <p v-if="page.tries" class="text-sm text-muted">Rung {{ page.tries === 1 ? 'once' : `${page.tries} times` }}, nobody answered.</p>
    </template>
    <ol class="space-y-5">
      <li v-for="s in page.script" :key="s.key" class="space-y-2">
        <p class="text-highlighted">“{{ s.say }}”</p>
        <ul v-if="s.read.length" class="space-y-0.5 border-l-2 border-accented pl-3 font-medium text-highlighted"><li v-for="r in s.read" :key="r">{{ r }}</li></ul>
        <p v-else-if="s.key === 'rates' || s.key === 'days'" class="border-l-2 border-accented pl-3 text-muted">The pack doesn't say. Ask them.</p>
        <fieldset v-if="isPoint(s.key)" class="flex flex-wrap items-center gap-2">
          <legend class="sr-only">{{ CALL_POINTS[s.key].ask }}</legend>
          <span class="min-w-0 grow basis-56 text-sm text-muted" aria-hidden="true">{{ CALL_POINTS[s.key].ask }}</span>
          <UButton label="Yes" :color="points[s.key] === true ? 'primary' : 'neutral'" :variant="points[s.key] === true ? 'solid' : 'outline'" :aria-pressed="points[s.key] === true" class="min-w-16 justify-center" @click="points[s.key as CallPoint] = true" />
          <UButton label="No" :color="points[s.key] === false ? 'error' : 'neutral'" :variant="points[s.key] === false ? 'solid' : 'outline'" :aria-pressed="points[s.key] === false" class="min-w-16 justify-center" @click="points[s.key as CallPoint] = false" />
        </fieldset>
      </li>
    </ol>
    <UFormField v-if="failed.length" label="What the scout should put right" help="The scout reads this." class="mt-5"><UTextarea v-model="note" :rows="3" autoresize :maxlength="VERIFY_LIMITS.note" class="w-full" /></UFormField>
    <template #footer>
      <div class="flex flex-wrap gap-2">
        <UButton v-if="failed.length" label="Send it back" :disabled="!!left || !note.trim()" :loading="busy === 'call'" @click="save" />
        <UButton v-else label="The call passed" :disabled="!!left || page.saidNo" :loading="busy === 'call'" @click="save" />
        <UButton label="Nobody answered" color="neutral" variant="outline" :loading="busy === 'nobody'" @click="nobody" />
      </div>
    </template>
  </UCard>
</template>
