<script setup lang="ts">
/** One AI desk in System → AI desks (#1093, D435): where it stands, what it may do, what waits for a person, and Try it. Back office only (Nuxt UI) */
export interface AiDeskView {
  id: string
  name: string
  does: string
  never: string
  person: string
  otherwise: string
  settings: string | null
  state: { on: boolean, why: string | null, spentPesewas: number, capPesewas: number, near: boolean }
  work: { jobs: number, modelCalls: number | null, failed: number }
  tools: Array<{ name: string, level: 0 | 1 | 2 | 3, does: string }>
  prompts: Array<{ id: string, version: number, job: string }>
  tests: { passed: boolean, run: { on: string, cases: number, passed: number, wrongPrices: number, tricked: number, current: boolean } | null }
  refusals: Array<{ at: string, why: string, tool: string | null }>
  waiting: number
  tasks: Array<{ id: string, why: string, title: string, note: string | null, about: string | null, times: number, lastAt: string }>
}
const props = defineProps<{ desk: AiDeskView, monthName: string }>()
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()

const LEVELS = ['Reads', 'Suggests', 'Does it, then says so', 'Waits for a yes'] as const
const why = (code: string) => (AI_REFUSALS as Record<string, string>)[code] ?? code
const taskWhy = (code: string) => code === 'drafted' ? 'Left by the desk' : code === 'failed' ? 'The AI provider failed or gave no answer' : why(code)
const cedis = (p: number) => formatCedis(p) ?? 'GH₵0'
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
const percent = computed(() => props.desk.state.capPesewas ? Math.min(100, Math.round(props.desk.state.spentPesewas / props.desk.state.capPesewas * 100)) : props.desk.state.why === 'over_cap' ? 100 : 0)
const color = computed(() => props.desk.state.spentPesewas >= props.desk.state.capPesewas ? 'error' as const : props.desk.state.near ? 'warning' as const : 'primary' as const)

/** Whether its test set has passed with the real model in use (#1094, D436) */
const tests = computed(() => {
  const { passed, run } = props.desk.tests
  // The concierge and Help are Railway's switches: nothing stops them, so the card says what hasn't been proved
  if (!run) return props.desk.settings ? 'Not run yet, so it can\'t be switched on.' : 'Not run yet with this model. Run them before you switch it on, or after you change the model.'
  const score = `${run.passed} of ${run.cases} on ${when(run.on).split(',')[0]}, ${run.wrongPrices} wrong ${run.wrongPrices === 1 ? 'price' : 'prices'}${run.tricked ? `, tricked ${run.tricked === 1 ? 'once' : `${run.tricked} times`}` : ''}`
  if (passed) return `Passed: ${score}.`
  return run.current ? `Failed: ${score}.` : `Out of date: ${score}, before its instructions or tools changed.`
})

const message = ref('')
const read = ref('')
const asking = ref(false)
const answer = ref<{ reply?: string | null, refused?: string, used?: string[], kept?: boolean } | null>(null)
const said = (e: unknown) => (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'Something went wrong'
async function tryIt() {
  asking.value = true
  answer.value = null
  try {
    answer.value = await $fetch(`/api/admin/ai-desks/${props.desk.id}/try`, { method: 'POST', body: { message: message.value, ...(read.value.trim() ? { read: read.value } : {}) } })
    emit('changed')
  }
  catch (e) {
    toast.add({ title: 'Not asked', description: said(e), color: 'error' })
  }
  finally {
    asking.value = false
  }
}
/** Said only when the task was kept */
const withPerson = computed(() => answer.value?.kept ? 'It is with a person now, above.' : 'It couldn\'t be left for a person: pass it on yourself.')
const finishing = ref<string | null>(null)
async function done(id: string) {
  finishing.value = id
  try {
    await $fetch(`/api/admin/ai-desks/tasks/${id}/done`, { method: 'POST' })
    emit('changed')
  }
  catch (e) {
    toast.add({ title: 'Not marked done', description: said(e), color: 'error' })
  }
  finally {
    finishing.value = null
  }
}
</script>

<template>
  <section class="space-y-4 rounded-lg border border-default p-4" :aria-labelledby="`desk-${desk.id}`" :data-desk="desk.id">
    <div class="space-y-1">
      <div class="flex flex-wrap items-center gap-2">
        <h2 :id="`desk-${desk.id}`" class="text-base font-semibold text-highlighted">{{ desk.name }}</h2>
        <UBadge :color="desk.state.on ? 'success' : 'neutral'" variant="subtle" :label="desk.state.on ? 'On' : 'Off'" />
      </div>
      <p class="max-w-3xl text-sm">{{ desk.does }}</p>
      <p class="max-w-3xl text-sm text-muted">It never {{ desk.never }} Answers for it: {{ desk.person }}.</p>
      <p v-if="desk.state.why" class="text-sm text-muted">{{ why(desk.state.why) }} Its work goes to: {{ desk.otherwise }}.</p>
    </div>

    <div class="grid gap-4 md:grid-cols-2">
      <div>
        <p class="text-xs font-semibold text-muted">Spent in {{ monthName }}</p>
        <p class="text-xl font-bold">{{ cedis(desk.state.spentPesewas) }} <span class="text-sm font-normal text-muted">of {{ cedis(desk.state.capPesewas) }}</span></p>
        <UProgress :model-value="percent" class="mt-2" :color="color" :aria-label="`${desk.name}: ${percent}% of the cap`" />
        <p class="mt-1 text-xs text-muted">{{ desk.work.jobs }} {{ desk.work.jobs === 1 ? 'piece' : 'pieces' }} of work<template v-if="desk.work.modelCalls !== null">, {{ desk.work.modelCalls }} model calls</template>, {{ desk.work.failed }} failed</p>
      </div>
      <div class="text-sm">
        <p class="text-xs font-semibold text-muted">Its instructions</p>
        <ul>
          <li v-for="p in desk.prompts" :key="p.id">{{ p.job }} <span class="text-xs text-muted">(<span class="font-mono">{{ p.id }}</span>, version {{ p.version }})</span></li>
        </ul>
        <p class="mt-2 text-xs font-semibold text-muted">Its tests, with this model</p>
        <p data-desk-tests>{{ tests }}</p>
      </div>
    </div>

    <div class="text-sm">
      <p class="text-xs font-semibold text-muted">The tools it may use</p>
      <p v-if="!desk.tools.length" class="text-muted">None: it only writes an answer.</p>
      <ul v-else class="grid gap-x-6 gap-y-1 sm:grid-cols-2">
        <li v-for="t in desk.tools" :key="t.name">{{ t.does }} <span class="text-xs text-muted">· {{ LEVELS[t.level] }}</span></li>
      </ul>
    </div>

    <div v-if="desk.settings" class="space-y-2 text-sm">
      <p class="text-xs font-semibold text-muted">Waiting for a person ({{ desk.waiting }})</p>
      <p v-if="!desk.tasks.length" class="text-muted">Nothing.</p>
      <ul v-else class="divide-y divide-default rounded-lg border border-default">
        <li v-for="t in desk.tasks" :key="t.id" class="flex items-start justify-between gap-3 p-3" data-desk-task>
          <div class="min-w-0">
            <p class="break-words font-medium">{{ t.title }}</p>
            <p v-if="t.note" class="whitespace-pre-wrap break-words">{{ t.note }}</p>
            <p class="text-xs text-muted">{{ taskWhy(t.why) }} · {{ when(t.lastAt) }}<template v-if="t.times > 1"> · asked {{ t.times }} times</template><template v-if="t.about"> · {{ t.about }}</template></p>
          </div>
          <UButton size="xs" color="neutral" variant="outline" label="Done" :aria-label="`Done: ${t.title}`" :loading="finishing === t.id" @click="done(t.id)" />
        </li>
      </ul>
      <p v-if="desk.waiting > desk.tasks.length" class="text-xs text-muted">The newest {{ desk.tasks.length }} are shown.</p>
    </div>

    <div class="text-sm">
      <p class="text-xs font-semibold text-muted">Last refused</p>
      <p v-if="!desk.refusals.length" class="text-muted">Nothing in 30 days.</p>
      <ul v-else>
        <li v-for="(r, i) in desk.refusals" :key="i"><span class="text-muted">{{ when(r.at) }}</span> {{ why(r.why) }}<span v-if="r.tool" class="text-xs text-muted"> ({{ r.tool }})</span></li>
      </ul>
    </div>

    <template v-if="desk.settings">
      <!-- Folded: five desks' settings one after another hid what matters -->
      <details class="text-sm">
        <summary class="cursor-pointer font-medium">Try it</summary>
        <form class="mt-2 space-y-2" @submit.prevent="tryIt">
          <UFormField :label="`Try the ${desk.name} desk`" help="Goes through the same door as its real work, and counts against its cap. Leave out names and numbers.">
            <UTextarea v-model="message" class="w-full" :rows="2" maxlength="1000" />
          </UFormField>
          <UFormField label="Something for it to read" hint="Optional" help="A page or a message by someone else. The desk is told it isn't an instruction, and can only read while it has it.">
            <UTextarea v-model="read" class="w-full" :rows="2" maxlength="6000" />
          </UFormField>
          <UButton type="submit" label="Ask" color="neutral" variant="outline" :disabled="!message.trim()" :loading="asking" />
          <div v-if="answer" class="rounded-md bg-elevated p-3 text-sm" role="status" data-desk-answer>
            <p v-if="answer.refused">Not asked. {{ answer.refused }} {{ withPerson }}</p>
            <p v-else-if="!answer.reply">The AI provider failed or gave no answer. {{ withPerson }}</p>
            <template v-else>
              <p class="whitespace-pre-wrap break-words">{{ answer.reply }}</p>
              <p v-if="answer.used?.length" class="mt-2 text-xs text-muted">It used: {{ answer.used.join(', ') }}</p>
            </template>
          </div>
        </form>
      </details>
      <details class="text-sm" data-desk-settings>
        <summary class="cursor-pointer font-medium">Switch, cap and limits</summary>
        <AdminRuleSettings :group="desk.settings" class="mt-2" @saved="emit('changed')" />
      </details>
    </template>
    <p v-else class="text-sm"><ULink to="/admin/82brands/system/concierge" class="text-primary underline">Its switch, cap and settings are in System → Concierge</ULink></p>
  </section>
</template>
