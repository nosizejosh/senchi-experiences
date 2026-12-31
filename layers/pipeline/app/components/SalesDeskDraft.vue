<script setup lang="ts">
/**
 * One draft from the Sales desk (#1096, D472): read it, change it, approve it,
 * copy it, and say when you have sent it. Nothing is sent from here. A yes
 * goes to the approvals inbox's own route with the seal it was shown with.
 */
import { DRAFT_KIND_WORDS } from '../../shared/utils/salesDesk'
import type { SalesDeskPage } from '../../server/utils/salesDesk'

const props = defineProps<{ draft: SalesDeskPage['drafts'][number], lead: string, canWrite: boolean, open: boolean }>()
const emit = defineEmits<{ changed: [], again: [] }>()
const toast = useToast()
const STATE = {
  writing: ['Being written', 'info'], waiting: ['Waits for your yes', 'warning'], ready: ['Ready to send', 'success'],
  failed: ['Left for a person', 'error'], declined: ['Declined', 'neutral'], ran_out: ['Ran out', 'neutral'], withdrawn: ['Nothing left to do', 'neutral']
} as const
const state = computed(() => {
  const d = props.draft
  if (d.state === 'ready' && d.messages.every(m => m.sentAt)) return ['Sent', 'neutral'] as const
  return d.stale ? ['Price changed', 'error'] as const : STATE[d.state as keyof typeof STATE]
})
const many = computed(() => props.draft.messages.length > 1)
const unsent = computed(() => props.draft.messages.every(m => !m.sentAt))
const next = computed(() => props.draft.messages.findIndex(m => !m.sentAt))
const editing = ref(false)
/** The seal of what Change was pressed on, so somebody else's change meanwhile is never written over unseen (#1271) */
const changing = ref('')
const opened = ref<string[]>([])
const again = ref(false)
const texts = ref<string[]>([])
const busy = ref('')
const problem = ref('')
const words = (t: string) => t.trim().split(/\s+/).filter(Boolean).length
const when = (iso: string) => formatDate(new Date(iso), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })

function change() {
  texts.value = props.draft.messages.map(m => m.text)
  opened.value = [...texts.value]
  changing.value = props.draft.approval!.seal
  problem.value = ''
  editing.value = true
}
async function call(what: string, path: string, body?: Record<string, unknown>): Promise<{ status?: string, result?: string } | null> {
  busy.value = what
  problem.value = ''
  try {
    return await $fetch<{ status?: string, result?: string }>(path, { method: 'POST', body })
  }
  catch (e) {
    problem.value = (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'Try again in a moment.'
    // Changed or answered meanwhile: what is there now is what to read. What is being typed stays
    const x = e as { status?: number, data?: { data?: { changed?: boolean } } }
    if (x.status === 409 && (!editing.value || x.data?.data?.changed)) {
      again.value = editing.value
      emit('changed')
    }
    return null
  }
  finally {
    busy.value = ''
  }
}
/** It changed under an open form: a message nobody touched here takes what is there now, and the next save is to that */
watch(() => props.draft.approval?.seal, (seal) => {
  if (!again.value || !seal) return
  again.value = false
  const now = props.draft.messages.map(m => m.text)
  texts.value = now.map((t, i) => texts.value[i] == null || texts.value[i] === opened.value[i] ? t : texts.value[i]!)
  opened.value = now
  changing.value = seal
  problem.value = 'It has changed since you opened it. What you typed is still here, and the messages you didn\'t touch are as they are now. Read them, then save again.'
})
async function save() {
  if (!await call('edit', `/api/admin/approvals/${props.draft.approval!.id}/edit`, { seal: changing.value, change: { messages: texts.value.map(t => t.trim()) } })) return
  editing.value = false
  toast.add({ title: 'Changed. Read it, then approve it', color: 'success' })
  emit('changed')
}
async function copy(n: number, quiet = false): Promise<boolean> {
  // A page left open can hold yesterday's price: the server says what it is now
  if (!quiet && props.draft.kind === 'quote') {
    busy.value = 'copy'
    const now = await $fetch<SalesDeskPage>(`/api/admin/pipeline/${props.lead}/sales-desk`).then(p => p.drafts.find(d => d.id === props.draft.id)).catch(() => null)
    busy.value = ''
    if (now?.messages[n]?.filled !== props.draft.messages[n]!.filled) {
      toast.add({ title: 'Not copied', description: now ? 'It has changed since you opened this. Read it as it is now.' : 'The price couldn\'t be checked. Try again in a moment.', color: 'error' })
      emit('changed')
      return false
    }
  }
  try {
    await navigator.clipboard.writeText(props.draft.messages[n]!.filled!)
    if (!quiet) toast.add({ title: many.value ? `Message ${n + 1} copied` : 'Copied', description: 'Paste it where you write to them.', color: 'success' })
    return true
  }
  catch {
    if (!quiet) toast.add({ title: 'Not copied', description: 'Your browser didn\'t allow it. Select the words and copy them.', color: 'error' })
    return false
  }
}
async function approve() {
  const r = await call('approve', `/api/admin/approvals/${props.draft.approval!.id}/approve`, { seal: props.draft.approval!.seal })
  if (!r) return
  const ok = r.status === 'approved'
  // Only approved words are copied. A browser that no longer counts the tap by now refuses: Copy is on the message
  const copied = ok && await copy(0, true)
  toast.add({ title: !ok ? 'It needs a look' : copied ? (many.value ? 'Approved, and message 1 copied' : 'Approved and copied') : 'Approved', description: ok ? 'Send it yourself, then tap I sent it.' : r.result, color: ok ? 'success' : 'error' })
  emit('changed')
}
const base = computed(() => `/api/admin/pipeline/${props.lead}/sales-desk/drafts/${props.draft.id}`)
async function sent(n: number) {
  if (!await call(`sent-${n}`, `${base.value}/sent`, { message: n })) return
  toast.add({ title: 'Noted as sent', description: 'Set the next step and its day, so the follow-up is drafted when it falls due.', color: 'success' })
  emit('changed')
}
async function ask() {
  if (await call('ask', `${base.value}/ask`)) emit('changed')
}
</script>

<template>
  <li class="space-y-3 py-4 first:pt-0 last:pb-0" :data-draft="draft.id" :data-kind="draft.kind" :data-state="draft.state">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <p class="font-medium text-highlighted">{{ DRAFT_KIND_WORDS[draft.kind] }}<template v-if="draft.code"> for {{ draft.code }}</template> <span class="block text-sm font-normal text-muted">{{ when(draft.at) }}</span></p>
      <UBadge :label="state[0]" :color="state[1]" variant="subtle" />
    </div>

    <p v-if="draft.state === 'failed'" class="text-sm text-muted">The desk couldn't write it. Why is in System → AI desks. Write it yourself, or try again.</p>
    <p v-if="draft.state === 'writing'" class="text-sm text-muted">Reload the page in a minute.</p>
    <p v-if="draft.stale" class="text-sm text-error">{{ draft.stale }}</p>
    <p v-if="draft.reason" class="text-sm"><span class="font-medium">Why not:</span> {{ draft.reason }}</p>
    <p v-if="draft.approval?.cannot" class="text-sm text-error">{{ draft.approval.cannot }}</p>

    <form v-if="editing" class="space-y-3" @submit.prevent="save">
      <UFormField v-for="(_, i) in texts" :key="i" :label="many ? `Message ${i + 1}` : 'The message'" :help="`${words(texts[i]!)} words. [contact] and [sender] become the names when you copy${draft.kind === 'quote' ? ', and [price] the price' : ''}.`"><UTextarea v-model="texts[i]" class="w-full" :rows="7" autoresize /></UFormField>
      <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
      <div class="flex gap-2">
        <UButton type="submit" label="Save the change" :loading="busy === 'edit'" />
        <UButton label="Back" color="neutral" variant="ghost" @click="editing = false" />
      </div>
    </form>
    <template v-else>
      <div v-for="(m, i) in draft.messages" :key="i" class="space-y-2 rounded-md bg-elevated/50 p-3">
        <p v-if="many" class="text-sm font-medium text-highlighted">Message {{ i + 1 }}</p>
        <p class="whitespace-pre-line break-words text-sm" :class="draft.stale ? 'text-muted line-through' : ''">{{ m.filled ?? m.text }}</p>
        <div v-if="draft.state === 'ready' && !draft.stale" class="flex flex-wrap items-center gap-2">
          <UButton size="xs" color="neutral" variant="outline" icon="i-lucide-copy" label="Copy" :aria-label="many ? `Copy message ${i + 1}` : 'Copy'" :loading="busy === 'copy'" @click="copy(i)" />
          <span v-if="m.sentAt" class="text-sm text-muted">Sent {{ when(m.sentAt) }}</span>
          <UButton v-else-if="i === next" size="xs" color="neutral" variant="ghost" icon="i-lucide-check" label="I sent it" :aria-label="many ? `I sent it: message ${i + 1}` : 'I sent it'" :loading="busy === `sent-${i}`" @click="sent(i)" />
        </div>
      </div>
      <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
      <div class="flex flex-wrap gap-2">
        <template v-if="draft.approval">
          <UButton v-if="!draft.approval.cannot" size="sm" :label="many ? 'Approve and copy the first' : 'Approve and copy'" :loading="busy === 'approve'" @click="approve" />
          <UButton size="sm" color="neutral" variant="outline" label="Change" :disabled="!!busy" @click="change" />
        </template>
        <UButton v-if="['declined', 'ran_out'].includes(draft.state) || (draft.state === 'withdrawn' && open)" size="sm" color="neutral" variant="outline" label="Ask again" :loading="busy === 'ask'" @click="ask" />
        <UButton v-if="draft.state !== 'writing' && unsent && canWrite" size="sm" color="neutral" variant="ghost" :label="draft.state === 'failed' ? 'Try again' : 'Write it again'" :disabled="!!busy" @click="emit('again')" />
      </div>
    </template>
  </li>
</template>
