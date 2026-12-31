<script setup lang="ts">
/**
 * System → Ops access (#1092, D497, D498): the drafts that desks outside the
 * app left for a person, the tokens they call with, and how much one may do.
 * A token is shown once, as it is made. Sys-admins only (server middleware
 * refuses everyone else, D27; the API checks again). docs/manual/89-ops-access.md
 */
import { OPS_DRAFT_KINDS, OPS_TEXT, OPS_TOOL_NAMES, OPS_TOOLS, type OpsDraftKind, type OpsToolName } from '../../../../../../shared/utils/opsTools'

interface Token { id: string, desk: string, deskName: string, label: string, tools: OpsToolName[], ending: string, by: string | null, createdAt: string, expiresAt: string, lastUsedAt: string | null, calls: number, state: 'live' | 'expired' | 'revoked' | 'lapsed' }
interface Draft { id: string, deskName: string, kind: OpsDraftKind, title: string, body: string, sourceUrl: string | null, status: 'waiting' | 'used' | 'dropped', createdAt: string, doneAt: string | null, doneBy: string | null }
interface Office { on: boolean, tokenDays: number, desks: Array<{ id: string, name: string }>, tokens: Token[], waiting: number, drafts: Draft[] }

const { data, error, refresh } = await useFetch<Office>('/api/admin/ops', { key: 'admin-ops' })
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const STATES = { live: { label: 'Works', color: 'success' }, expired: { label: 'Ran out', color: 'neutral' }, revoked: { label: 'Revoked', color: 'neutral' }, lapsed: { label: 'Stopped', color: 'warning' } } as const
const waiting = computed(() => (data.value?.drafts ?? []).filter(d => d.status === 'waiting'))
const done = computed(() => (data.value?.drafts ?? []).filter(d => d.status !== 'waiting'))
const reads = OPS_TOOL_NAMES.filter(t => OPS_TOOLS[t].kind === 'reads')
const leaves = OPS_TOOL_NAMES.filter(t => OPS_TOOLS[t].kind === 'drafts')

const busy = ref('')
const said = ref('')
const problem = ref('')
async function run(what: string, work: () => Promise<string>) {
  if (busy.value) return
  busy.value = what
  said.value = problem.value = ''
  try {
    said.value = await work()
    await refresh()
  }
  catch (e) { problem.value = asApiError(e)?.data?.statusMessage ?? 'That didn\'t work. Try again in a moment.' }
  busy.value = ''
}

/* Making one */
const making = ref(false)
const form = reactive({ desk: '', label: '', days: 30, tools: [] as OpsToolName[] })
const made = ref('')
const copied = ref(false)
function start() {
  Object.assign(form, { desk: '', label: '', days: Math.min(30, data.value?.tokenDays ?? 30), tools: [] })
  made.value = problem.value = ''
  copied.value = false
  making.value = true
}
const tick = (t: OpsToolName, on: boolean | 'indeterminate') => { form.tools = on === true ? [...form.tools, t] : form.tools.filter(x => x !== t) }
const make = () => run('make', async () => {
  made.value = (await $fetch<{ token: string }>('/api/admin/ops/tokens', { method: 'POST', body: { ...form, days: Number(form.days) } })).token
  return ''
})
// Closed, the token is gone from the page too
watch(making, (open) => { if (!open) made.value = '' })
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  }
  catch { return false }
}
const copyToken = async () => { copied.value = await copy(made.value) }

/* Stopping one */
const stopping = ref<Token | null>(null)
const stopOpen = computed({ get: () => !!stopping.value, set: (v) => { if (!v) stopping.value = null } })
const stop = () => run('stop', async () => {
  const t = stopping.value!
  await $fetch(`/api/admin/ops/tokens/${t.id}/revoke`, { method: 'POST' })
  stopping.value = null
  return `${t.label} is revoked. It opens nothing from now on.`
})

/* What desks left */
const copyDraft = async (d: Draft) => { said.value = await copy(d.body) ? `${d.title} is copied. Tap Used once it is where it goes.` : 'Copying didn\'t work here. Select the words instead.' }
const finish = (d: Draft, as: 'used' | 'dropped') => run(d.id, async () => {
  await $fetch(`/api/admin/ops/drafts/${d.id}/done`, { method: 'POST', body: { as } })
  return as === 'used' ? `${d.title} is marked as used.` : `${d.title} is dropped.`
})
</script>

<template>
  <div class="space-y-6 p-4">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div class="space-y-1">
        <div class="flex flex-wrap items-center gap-2">
          <h1 class="text-xl font-semibold text-highlighted">Ops access</h1>
          <UBadge v-if="data" :color="data.on ? 'success' : 'neutral'" variant="subtle" :label="data.on ? 'On' : 'Off'" />
          <UBadge v-if="data?.waiting" color="warning" variant="subtle" :label="`${data.waiting} ${data.waiting === 1 ? 'draft waits' : 'drafts wait'} for a person`" />
        </div>
        <p class="max-w-3xl text-sm text-muted">Desks that run outside the app read our rules, figures, pipeline and atlas here, and leave drafts. None can pay, send, publish, change or delete anything, and none sees a contact.</p>
      </div>
      <UButton v-if="data" icon="i-lucide-key-round" label="Make a token" @click="start" />
    </div>

    <UAlert v-if="error" color="error" variant="subtle" title="This didn't load" :description="error.statusMessage || 'Try again in a moment.'" />
    <template v-else-if="data">
      <p aria-live="polite" class="text-sm text-success empty:hidden">{{ said }}</p>
      <p v-if="problem && !making && !stopping" role="alert" class="text-sm text-error">{{ problem }}</p>

      <UCard>
        <template #header><h2 class="font-semibold text-highlighted">Drafts they left</h2><p class="text-sm text-muted">Read one before you use it. Copying it is all this page does.</p></template>
        <p v-if="!waiting.length" class="text-sm text-muted">Nothing waits.</p>
        <ul v-else class="divide-y divide-default">
          <li v-for="d in waiting" :key="d.id" class="space-y-3 py-4 first:pt-0 last:pb-0">
            <div>
              <h3 class="break-words font-medium text-highlighted">{{ d.title }}</h3>
              <p class="text-sm text-muted">{{ OPS_DRAFT_KINDS[d.kind] }} from the {{ d.deskName }} desk · {{ day(d.createdAt) }}</p>
            </div>
            <p class="max-w-3xl whitespace-pre-wrap break-words text-sm">{{ d.body }}</p>
            <p v-if="d.sourceUrl" class="text-sm"><a :href="d.sourceUrl" target="_blank" rel="noopener noreferrer nofollow" class="break-all text-primary underline">{{ d.sourceUrl }}</a></p>
            <div class="flex flex-wrap gap-2">
              <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-copy" label="Copy" :aria-label="`Copy ${d.title}`" @click="copyDraft(d)" />
              <UButton size="sm" color="neutral" variant="outline" label="Used" :aria-label="`${d.title} was used`" :loading="busy === d.id" @click="finish(d, 'used')" />
              <UButton size="sm" color="neutral" variant="ghost" label="Drop" :aria-label="`Drop ${d.title}`" :disabled="!!busy" @click="finish(d, 'dropped')" />
            </div>
          </li>
        </ul>
        <details v-if="done.length" class="mt-4 text-sm">
          <summary class="cursor-pointer text-muted">Used and dropped lately ({{ done.length }})</summary>
          <ul class="mt-2 space-y-1"><li v-for="d in done" :key="d.id" class="break-words">{{ d.title }} <span class="text-muted">· {{ d.status }} by {{ d.doneBy ?? 'someone who left' }}, {{ day(d.doneAt!) }}</span></li></ul>
        </details>
      </UCard>

      <UCard>
        <template #header><h2 class="font-semibold text-highlighted">Tokens</h2><p class="text-sm text-muted">One for each desk. Give it only what its work needs.</p></template>
        <p v-if="!data.tokens.length" class="text-sm text-muted">There are none, so nothing outside the app can call.</p>
        <ul v-else class="divide-y divide-default">
          <li v-for="t in data.tokens" :key="t.id" class="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
            <div class="min-w-0 space-y-1">
              <p class="flex flex-wrap items-center gap-2"><span class="break-words font-medium" :class="t.state === 'live' ? 'text-highlighted' : 'text-muted'">{{ t.label }}</span><UBadge :color="STATES[t.state].color" variant="subtle" size="sm" :label="STATES[t.state].label" /></p>
              <p class="text-sm text-muted">{{ t.deskName }} desk · ends in <span class="font-mono">{{ t.ending }}</span> · made by {{ t.by ?? 'someone who left' }} · {{ t.state === 'expired' ? 'ran out' : 'runs out' }} {{ day(t.expiresAt) }}</p>
              <p class="text-sm text-muted">{{ t.tools.map(x => OPS_TOOLS[x].label).join(', ') || 'Nothing it could call is left' }}</p>
              <p class="text-sm text-muted">{{ t.lastUsedAt ? `${t.calls.toLocaleString('en-GB')} ${t.calls === 1 ? 'call' : 'calls'}, the last on ${day(t.lastUsedAt)}` : 'Never used' }}</p>
              <p v-if="t.state === 'lapsed'" class="text-sm">Whoever made it is no longer a sys-admin. Revoke it, and make another if the desk still needs one.</p>
            </div>
            <UButton v-if="t.state === 'live' || t.state === 'lapsed'" size="sm" color="error" variant="ghost" label="Revoke" :aria-label="`Revoke ${t.label}`" @click="stopping = t" />
          </li>
        </ul>
      </UCard>

      <AdminRuleSettings group="ops-api" @saved="refresh" />
    </template>

    <UModal v-model:open="making" :title="made ? 'Copy it now' : 'Make a token'" :description="made ? 'This is the only time it is shown. Lost, make another.' : 'It opens the ops API for one desk, for what you tick.'" :dismissible="!made">
      <template #body>
        <div v-if="made" class="space-y-4">
          <p class="break-all rounded-lg border border-default p-3 font-mono text-sm" data-testid="ops-token">{{ made }}</p>
          <p class="text-sm text-muted">Keep it where the desk's other keys are, never in a chat or a document.</p>
          <p aria-live="polite" class="text-sm text-success empty:hidden">{{ copied ? 'Copied.' : '' }}</p>
          <div class="flex justify-end gap-2"><UButton icon="i-lucide-copy" label="Copy" color="neutral" variant="outline" @click="copyToken" /><UButton label="Done" @click="making = false" /></div>
        </div>
        <form v-else class="space-y-4" @submit.prevent="make">
          <UFormField label="Desk"><USelect v-model="form.desk" :items="(data?.desks ?? []).map(d => ({ value: d.id, label: d.name }))" placeholder="Choose" class="w-full" /></UFormField>
          <UFormField label="What it is for"><UInput v-model="form.label" :maxlength="OPS_TEXT.label" placeholder="The Sunday brief" class="w-full" /></UFormField>
          <UFormField label="Days it lasts" :help="`At most ${data?.tokenDays}.`"><UInput v-model="form.days" type="number" :min="1" :max="data?.tokenDays" class="w-28" /></UFormField>
          <fieldset class="space-y-2">
            <legend class="text-sm font-medium text-highlighted">It may read</legend>
            <UCheckbox v-for="t in reads" :key="t" :model-value="form.tools.includes(t)" :label="OPS_TOOLS[t].label" :description="OPS_TOOLS[t].does" @update:model-value="v => tick(t, v)" />
          </fieldset>
          <fieldset class="space-y-2">
            <legend class="text-sm font-medium text-highlighted">It may leave, for a person</legend>
            <UCheckbox v-for="t in leaves" :key="t" :model-value="form.tools.includes(t)" :label="OPS_TOOLS[t].label" :description="OPS_TOOLS[t].does" @update:model-value="v => tick(t, v)" />
          </fieldset>
          <p v-if="problem" role="alert" class="text-sm text-error">{{ problem }}</p>
          <div class="flex justify-end gap-2"><UButton label="Cancel" color="neutral" variant="ghost" @click="making = false" /><UButton type="submit" label="Make it" :loading="busy === 'make'" /></div>
        </form>
      </template>
    </UModal>
    <UModal v-model:open="stopOpen" title="Revoke this token?" description="The desk's next call is refused. It can't be brought back.">
      <template #body>
        <div class="space-y-4">
          <p class="font-medium text-highlighted">{{ stopping?.label }}</p>
          <p v-if="problem" role="alert" class="text-sm text-error">{{ problem }}</p>
          <div class="flex justify-end gap-2"><UButton label="Keep it" color="neutral" variant="ghost" @click="stopping = null" /><UButton label="Revoke it" color="error" :loading="busy === 'stop'" @click="stop" /></div>
        </div>
      </template>
    </UModal>
  </div>
</template>
