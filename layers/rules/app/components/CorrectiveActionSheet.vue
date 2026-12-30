<script setup lang="ts">
/**
 * One corrective action (#1126, D478, D479): what happened, the step it is at
 * with only that step's questions, and everything done before. The last step
 * asks for something lasting that changed; one closed says when it is looked
 * at again, and asks whether it held where nothing measures it.
 */
import type { CorrectiveActions, OneCorrectiveAction } from '../../server/utils/correctiveActions'
import { CORRECTIVE_CAUSES, CORRECTIVE_KINDS, CORRECTIVE_STEPS, CORRECTIVE_TEXT, DONE_BY_HAND, LASTING, type CorrectiveCause, type HandStep, type LastingKind } from '../../shared/utils/correctiveAction'

const props = defineProps<{ record: CorrectiveActions['records'][number], others: CorrectiveActions['records'] }>()
const emit = defineEmits<{ close: [], saved: [], open: [number: number] }>()
const toast = useToast()
const { data, refresh, error } = useFetch<OneCorrectiveAction>(`/api/admin/corrective-actions/${props.record.id}`, { key: `corrective-${props.record.id}` })
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
const day = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

const step = computed(() => props.record.step)
const at = computed(() => (DONE_BY_HAND as readonly string[]).indexOf(step.value))
const words = ref('')
const cause = ref<CorrectiveCause>()
const code = ref(false)
const pullRequest = ref('')
const changedKind = ref<LastingKind>()
const changedRef = ref('')
watch(changedKind, () => { changedRef.value = '' })
const causes = Object.entries(CORRECTIVE_CAUSES).map(([value, label]) => ({ value: value as CorrectiveCause, label }))
const lasting = Object.entries(LASTING).map(([value, l]) => ({ value: value as LastingKind, label: l.label }))
/** The changes there really were, of the kind chosen */
const changes = computed(() => (data.value?.changes ?? []).filter(c => c.kind === changedKind.value).map(c => ({ value: c.ref, label: `${c.says} · ${day(c.at)}` })))
/** The app did something wrong, and nothing on this round says yet what put it right */
const codeUnnamed = computed(() => props.record.cause === 'software' && !(data.value?.events ?? []).some(e => e.round === props.record.round && e.pullRequest))
const needsPr = computed(() => (step.value === 'correct' && code.value) || (step.value === 'prevent' && (changedKind.value === 'test' || codeUnnamed.value)))
const ready = computed(() => words.value.trim().length >= 10 && (step.value !== 'cause' || !!cause.value) && (!needsPr.value || !!pullRequest.value.trim()) && (step.value !== 'prevent' || (!!changedKind.value && changedRef.value.trim().length >= 5)))

const busy = ref<string | null>(null)
const problem = ref('')
async function send(what: string, path: string, body: Record<string, unknown>, said: string) {
  busy.value = what
  problem.value = ''
  try {
    await $fetch(`/api/admin/corrective-actions/${props.record.id}/${path}` as string, { method: 'POST', body: { basedOn: data.value!.updatedAt, words: words.value, ...body } })
    toast.add({ title: said, color: 'success' })
    words.value = ''
    pullRequest.value = ''
    emit('saved')
  }
  catch (e) {
    problem.value = (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'That didn\'t save. Try again.'
    if ((e as { statusCode?: number }).statusCode === 409) await refresh()
  }
  finally {
    busy.value = null
  }
}
const DONE: Record<HandStep, string> = { contain: 'Contained. Next, the cause', cause: 'Cause kept. Next, put it right', correct: 'Put right. Next, stop it coming back', prevent: 'Closed' }
const BUTTON: Record<HandStep, string> = { contain: 'It is contained', cause: 'That is the cause', correct: 'It is put right', prevent: 'Close it' }
const take = () => send('step', 'step', {
  step: step.value, ...(step.value === 'cause' ? { cause: cause.value } : {}), ...(step.value === 'correct' ? { code: code.value } : {}), ...(needsPr.value ? { pullRequest: pullRequest.value } : {}),
  ...(step.value === 'prevent' ? { changedKind: changedKind.value, changedRef: changedRef.value } : {})
}, DONE[step.value as HandStep])
const answer = (held: boolean) => send(held ? 'held' : 'back', 'check', { held }, held ? 'It held' : 'Opened again, from the start')
const tooSoon = computed(() => !!props.record.checkFrom && new Date(props.record.checkFrom) > new Date())

const SAID: Record<string, string> = { opened: 'Opened', again: 'Happened again while it was open', before: 'Happened again, from before the fix', recurred: 'It came back', contained: 'Contained', cause: 'Cause', corrected: 'Put right', prevented: 'Closed: something lasting changed', asked: 'Nothing in the app could say whether it held, so you were asked', held: 'It held', void: 'What opened it didn\'t happen: a test booking\'s rating, or money that never went back' }
/** The app's own proof, or the owner's word */
const heldBy = (e: OneCorrectiveAction['events'][number]) => e.what === 'held' && !e.by && e.facts.seen ? `Looked at ${e.facts.seen} since, and it didn't happen again.` : null
const history = computed(() => (data.value?.events ?? []).toReversed())
const rounds = computed(() => props.record.round > 1)
</script>

<template>
  <USlideover :open="true" :title="`#${record.number} · ${record.title}`" :description="`${CORRECTIVE_KINDS[record.kind].label}. ${record.owner} has it.${record.round > 1 ? ` It has come back ${record.round === 2 ? 'once' : `${record.round - 1} times`}.` : ''}`" :ui="{ content: 'max-w-xl', header: 'pe-14' }" @update:open="(v: boolean) => { if (!v) emit('close') }">
    <template #body>
      <div class="space-y-6" :data-corrective-open="record.number">
        <p v-if="error" class="text-sm text-error">It didn't load: {{ error.statusMessage ?? 'try again in a moment' }}</p>
        <div v-if="data?.link || others.length" class="flex flex-wrap gap-2">
          <UButton v-if="data?.link" :to="data.link.to" :target="data.link.to.startsWith('http') ? '_blank' : undefined" :label="data.link.label" size="sm" color="neutral" variant="outline" trailing-icon="i-lucide-arrow-right" />
          <UButton v-for="o in others" :key="o.id" :label="`Same booking: #${o.number}`" size="sm" color="neutral" variant="ghost" @click="emit('open', o.number)" />
        </div>

        <ol v-if="step !== 'void'" class="flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Steps">
          <li v-for="(s, i) in DONE_BY_HAND" :key="s" class="flex items-center gap-1.5" :class="at === i ? 'font-medium text-highlighted' : 'text-muted'" :aria-current="at === i ? 'step' : undefined">
            <UIcon :name="at < 0 || i < at ? 'i-lucide-circle-check' : at === i ? 'i-lucide-circle-dot' : 'i-lucide-circle'" class="size-4 shrink-0" />{{ CORRECTIVE_STEPS[s].label }}<span v-if="at < 0 || i < at" class="sr-only">, done</span>
          </li>
        </ol>

        <form v-if="at >= 0 && data" class="space-y-4 rounded-lg border border-default p-4" @submit.prevent="take">
          <div class="space-y-1">
            <h3 class="font-medium text-highlighted">{{ CORRECTIVE_STEPS[step].label }}</h3>
            <p v-if="record.due" class="text-sm" :class="record.late ? 'text-error' : 'text-muted'">{{ record.late ? `Late since ${when(record.due)}` : `By ${when(record.due)}, Ghana time` }}</p>
          </div>
          <UFormField v-if="step === 'cause'" label="Cause" name="cause"><USelect v-model="cause" :items="causes" placeholder="Choose the nearest" class="w-full" /></UFormField>
          <template v-if="step === 'prevent'">
            <UFormField label="What changed" name="changed-kind" help="It can't close without one."><USelect v-model="changedKind" :items="lasting" placeholder="Choose one" class="w-full" /></UFormField>
            <UFormField v-if="changedKind" :label="LASTING[changedKind].picked ? 'Which change' : 'Which one'" name="changed-ref" :help="LASTING[changedKind].help">
              <template v-if="LASTING[changedKind].picked">
                <USelect v-if="changes.length" v-model="changedRef" :items="changes" placeholder="Choose it" class="w-full" />
                <p v-else class="text-sm text-muted">Nothing of this kind has changed since this opened on {{ day(record.openedAt) }}.</p>
              </template>
              <UInput v-else v-model="changedRef" class="w-full" :maxlength="CORRECTIVE_TEXT.ref" />
            </UFormField>
          </template>
          <UFormField :label="CORRECTIVE_STEPS[step].asks" name="words" help="Leave a guest's name and number out."><UTextarea v-model="words" class="w-full" :rows="3" :maxlength="CORRECTIVE_TEXT.words" /></UFormField>
          <UCheckbox v-if="step === 'correct'" v-model="code" label="It changed the app's code" />
          <UFormField v-if="needsPr" label="Pull request" name="pull-request" :help="`${data.repo}/pull/…`"><UInput v-model="pullRequest" type="url" class="w-full" /></UFormField>
          <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
          <UButton type="submit" :label="BUTTON[step as HandStep]" :loading="busy === 'step'" :disabled="!ready" />
        </form>

        <form v-else-if="step === 'check' && data" class="space-y-4 rounded-lg border border-default p-4" @submit.prevent>
          <div class="space-y-1">
            <h3 class="font-medium text-highlighted">{{ CORRECTIVE_STEPS.check.label }}</h3>
            <p class="text-sm" :class="record.late ? 'text-error' : 'text-muted'">
              <template v-if="tooSoon">It closed on {{ day(record.closedAt!) }} and is looked at again on {{ day(record.checkFrom!) }}. If the same thing happens before then, it opens again.</template>
              <template v-else-if="record.asked">Nothing in the app can say whether it held, so you do.</template>
              <template v-else>The app is looking. It says so itself when something shows that it held, waits while a rule is over its limit, and asks you when it can't say.</template>
            </p>
          </div>
          <UFormField label="How do you know?" name="words" help="Leave a guest's name and number out."><UTextarea v-model="words" class="w-full" :rows="3" :maxlength="CORRECTIVE_TEXT.words" /></UFormField>
          <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
          <div class="flex flex-wrap gap-2">
            <UButton v-if="record.asked" label="It held" :loading="busy === 'held'" :disabled="words.trim().length < 10" @click="answer(true)" />
            <UButton label="It came back" color="neutral" variant="outline" :loading="busy === 'back'" :disabled="words.trim().length < 10" @click="answer(false)" />
          </div>
        </form>

        <section v-if="history.length" class="space-y-2" aria-labelledby="corrective-history">
          <h3 id="corrective-history" class="text-sm font-medium text-highlighted">What happened, newest first</h3>
          <ol class="divide-y divide-default rounded-lg border border-default text-sm">
            <li v-for="e in history" :key="e.id" class="space-y-1 p-3" :data-event="e.what">
              <p class="flex flex-wrap items-baseline justify-between gap-2"><span class="font-medium text-highlighted">{{ SAID[e.what] ?? e.what }}<template v-if="e.what === 'cause' && e.facts.cause">: {{ CORRECTIVE_CAUSES[e.facts.cause as CorrectiveCause]?.toLowerCase() }}</template></span><span class="text-xs text-muted">{{ when(e.at) }} · {{ e.by ?? 'The app' }}<template v-if="rounds"> · round {{ e.round }}</template></span></p>
              <p v-if="e.on && ['opened', 'again', 'before', 'recurred'].includes(e.what)" class="text-xs text-muted">Happened on {{ day(e.on) }}<template v-if="e.facts.booking"> · {{ e.facts.booking }}</template><template v-if="e.facts.reference"> · payment {{ e.facts.reference }}</template></p>
              <p v-if="e.facts.says">{{ LASTING[e.facts.changed as LastingKind]?.label }}: {{ e.facts.says }}</p>
              <p v-if="e.words" class="break-words whitespace-pre-wrap">{{ e.words }}</p>
              <p v-if="heldBy(e)" class="text-muted">{{ heldBy(e) }}</p>
              <a v-if="e.pullRequest" :href="e.pullRequest" target="_blank" rel="noopener" class="text-primary underline">Pull request #{{ e.pullRequest.split('/').pop() }}</a>
            </li>
          </ol>
        </section>
      </div>
    </template>
  </USlideover>
</template>
