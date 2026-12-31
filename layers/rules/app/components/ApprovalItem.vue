<script setup lang="ts">
/**
 * One thing waiting for a yes (#1090, D451): what will happen, why, and
 * Approve, Change or Decline. It sends back the seal it was shown with, so a
 * yes is only ever to these words. A draft's words are changed here too, and
 * once approved copied, to be sent by hand (#1271, D491).
 */
import type { ShownApproval } from '../../server/approvals/approvals'

const props = defineProps<{ item: ShownApproval }>()
/** `lost`: somebody answered it, or it ran out, while words were being typed here */
const emit = defineEmits<{ changed: [], lost: [{ title: string, texts: string[] }] }>()
const toast = useToast()
const doing = ref<'approve' | 'edit' | 'decline' | null>(null)
const mode = ref<'read' | 'edit' | 'decline'>('read')
const reason = ref('')
const cedis = ref<Record<string, number>>({})
const texts = ref<Record<string, string[]>>({})
/** The words as they were when Change was pressed: a box nobody touched follows what is there now */
const opened = ref<Record<string, string[]>>({})
/** The seal of what was being changed when somebody pressed Change: the list refreshes under an open form */
const changing = ref('')
const problem = ref('')
const waiting = computed(() => props.item.status === 'waiting')
const late = computed(() => !!props.item.due && Date.parse(props.item.due) < Date.now())
const COLOUR = { waiting: 'warning', doing: 'info', approved: 'success', failed: 'error', unsure: 'error' } as Record<string, 'warning' | 'info' | 'success' | 'error'>
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
const money = (pesewas: number) => `GH₵${(pesewas / 100).toLocaleString('en-GB', { minimumFractionDigits: pesewas % 100 ? 2 : 0 })}`
const count = (t: string) => t.trim().split(/\s+/).filter(Boolean).length
const changedFrom = computed(() => props.item.fields.flatMap((f) => {
  if (f.unit === 'pesewas') return f.was != null && f.was !== f.value ? [`${f.label.toLowerCase()} from ${money(f.was)} to ${money(f.value)}`] : []
  const which = f.was ? f.value.flatMap((t, i) => t === f.was![i] ? [] : [i + 1]) : []
  return which.length ? [f.value.length > 1 ? `${f.label.toLowerCase()} ${which.join(' and ')}` : 'the words'] : []
}))
function change() {
  cedis.value = Object.fromEntries(props.item.fields.flatMap(f => f.unit === 'pesewas' ? [[f.key, f.value / 100]] : []))
  texts.value = Object.fromEntries(props.item.fields.flatMap(f => f.unit === 'words' ? [[f.key, [...f.value]]] : []))
  opened.value = Object.fromEntries(Object.entries(texts.value).map(([k, v]) => [k, [...v]]))
  changing.value = props.item.seal
  problem.value = ''
  mode.value = 'edit'
}
const typed = computed(() => props.item.fields.every(f => f.unit !== 'words' || texts.value[f.key]?.every(t => t.trim())))
const changes = () => Object.fromEntries(props.item.fields.map(f => [f.key, f.unit === 'words' ? texts.value[f.key]!.map(t => t.trim()) : Math.round((cedis.value[f.key] ?? 0) * 100)]))
async function send(what: 'approve' | 'edit' | 'decline') {
  doing.value = what
  problem.value = ''
  try {
    const body = what === 'approve' ? { seal: props.item.seal } : what === 'edit' ? { seal: changing.value, change: changes() } : { reason: reason.value }
    const r = await $fetch<{ status?: string, result?: string }>(`/api/admin/approvals/${props.item.id}/${what}`, { method: 'POST', body })
    const bad = r.status === 'failed' || r.status === 'unsure'
    toast.add({ title: bad ? 'It was approved, and needs a look' : what === 'approve' ? 'Approved' : what === 'edit' ? 'Changed. Read it, then approve it' : 'Declined', description: r.result || undefined, color: bad ? 'error' : 'success' })
    mode.value = 'read'
    emit('changed')
  }
  catch (e) {
    problem.value = (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'Try again in a moment.'
    // Changed, answered or run out meanwhile: what is there now is what to read
    if ((e as { status?: number }).status === 409) {
      emit('changed')
      const data = (e as { data?: { data?: { changed?: boolean } } }).data?.data
      if (what !== 'edit' || !props.item.fields.some(f => f.unit === 'words')) mode.value = 'read'
      // What somebody typed isn't thrown away: it goes over what is there now only when they press it again
      else if (data?.changed) {
        if (props.item.seal !== changing.value) anew(props.item.seal)
        else again.value = true
      }
    }
  }
  finally {
    doing.value = null
  }
}
/** It changed under an open form: the next press is about what the list shows now, and says so. A message nobody touched here takes what somebody else made of it */
const again = ref(false)
function anew(seal: string) {
  again.value = false
  changing.value = seal
  for (const f of props.item.fields) {
    if (f.unit !== 'words') continue
    texts.value[f.key] = f.value.map((now, i) => { const mine = texts.value[f.key]?.[i]; return mine == null || mine === opened.value[f.key]?.[i] ? now : mine })
    opened.value[f.key] = [...f.value]
  }
  problem.value = 'It has changed since you opened it. It is above as it is now, and what you typed is still in its box. Read it, then press Change it again.'
}
watch(() => props.item.seal, (seal) => { if (again.value) anew(seal) })
function back() {
  mode.value = 'read'
  problem.value = ''
  again.value = false
}
// Answered by somebody else: it leaves this list, and the form with it
onBeforeUnmount(() => {
  const mine = mode.value === 'edit' ? Object.entries(texts.value).flatMap(([k, v]) => v.filter((t, i) => t.trim() && t !== opened.value[k]?.[i])) : []
  if (mine.length) emit('lost', { title: props.item.title, texts: mine })
})

const copying = ref<number | null>(null)
/** Words the browser wouldn't copy, to select by hand */
const byHand = ref('')
async function copy(n: number) {
  copying.value = n
  problem.value = ''
  byHand.value = ''
  try {
    // Asked for as it is copied: a price can have moved, and names are put in only now
    const asked = $fetch<{ messages: string[] }>(`/api/admin/approvals/${props.item.id}/words`).then(r => r.messages[n] ?? '')
    // Safari copies only within the tap itself, so the browser is handed the words to come
    const copied = 'ClipboardItem' in window && navigator.clipboard?.write
      ? navigator.clipboard.write([new ClipboardItem({ 'text/plain': asked.then(t => new Blob([t], { type: 'text/plain' })) })])
      : asked.then(t => navigator.clipboard.writeText(t))
    copied.catch(() => {})
    const text = await asked
    try {
      await copied
      toast.add({ title: props.item.copies.length > 1 ? `Message ${n + 1} copied` : 'Copied', description: 'Nothing was sent. Paste it where you write to them.', color: 'success' })
    }
    catch { byHand.value = text }
  }
  catch (e) {
    problem.value = (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'Try again in a moment.'
    if ((e as { status?: number }).status === 409) emit('changed')
  }
  finally {
    copying.value = null
  }
}
</script>

<template>
  <li class="space-y-2 p-3" :data-approval="item.id" :data-status="item.status">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <p class="min-w-0 font-medium text-highlighted">{{ item.title }}</p>
      <span class="flex flex-wrap gap-1">
        <UBadge v-if="item.door" :label="item.door" color="neutral" variant="outline" />
        <UBadge :label="item.words" :color="COLOUR[item.status] ?? 'neutral'" variant="subtle" />
      </span>
    </div>
    <blockquote v-for="(s, i) in item.said" :key="i" class="border-s-2 border-default ps-3 text-sm"><span class="block text-muted">{{ s.about }}</span><span class="break-words">{{ s.words }}</span></blockquote>
    <p v-if="item.will && ['waiting', 'doing', 'approved'].includes(item.status)" class="whitespace-pre-line break-words text-sm">{{ item.will }}</p>
    <NuxtLink v-if="item.link" :to="item.link.to" :target="mode === 'edit' ? '_blank' : undefined" class="inline-block text-sm underline">{{ item.link.label }}</NuxtLink>
    <dl class="text-sm text-muted">
      <div><dt class="inline font-medium">Why:</dt> <dd class="inline">{{ item.why.join(' ') }}</dd></div>
      <div><dt class="inline font-medium">Asked by:</dt> <dd class="inline">{{ item.from }}, {{ when(item.at) }}</dd></div>
      <div v-for="c in changedFrom" :key="c"><dt class="inline font-medium">Changed:</dt> <dd class="inline">{{ c }}<template v-if="item.editedBy">, by {{ item.editedBy }}</template></dd></div>
      <div v-if="item.reason"><dt class="inline font-medium">Why not:</dt> <dd class="inline">{{ item.reason }}</dd></div>
      <div v-if="item.due" :class="late ? 'text-error' : ''" data-due><dt class="inline font-medium">Answer by:</dt> <dd class="inline">{{ when(item.due) }}, Ghana time<template v-if="late">. It is late</template></dd></div>
      <div v-if="waiting"><dt class="inline font-medium">Runs out:</dt> <dd class="inline">{{ when(item.expiresAt) }}, Ghana time</dd></div>
      <div v-else-if="item.decidedAt"><dt class="inline font-medium">Answered:</dt> <dd class="inline">{{ when(item.decidedAt) }}<template v-if="item.by">, {{ item.by }}</template></dd></div>
    </dl>
    <p v-if="item.result" class="text-sm" :class="['failed', 'unsure'].includes(item.status) ? 'text-error' : 'text-muted'">{{ item.result }}</p>
    <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>

    <div v-if="item.copies.length" class="space-y-2">
      <div class="flex flex-wrap items-center gap-2">
        <template v-for="(sentAt, i) in item.copies" :key="i">
          <span v-if="sentAt" class="text-sm text-muted">{{ item.copies.length > 1 ? `Message ${i + 1} sent` : 'Sent' }} {{ when(sentAt) }}</span>
          <UButton v-else size="sm" color="neutral" variant="outline" icon="i-lucide-copy" :label="item.copies.length > 1 ? `Copy message ${i + 1}` : 'Copy'" :loading="copying === i" :disabled="copying != null" @click="copy(i)" />
        </template>
      </div>
      <UFormField v-if="byHand" label="Your browser didn't allow it" help="Select the words and copy them."><UTextarea :model-value="byHand" class="w-full" readonly autoresize :rows="4" @focus="(e: FocusEvent) => (e.target as HTMLTextAreaElement).select()" /></UFormField>
    </div>

    <template v-if="waiting">
      <div v-if="mode === 'edit'" class="space-y-3">
        <template v-for="f in item.fields" :key="f.key">
          <UFormField v-if="f.unit === 'pesewas'" :label="`${f.label}, GH₵`" :help="f.help"><UInputNumber v-model="cedis[f.key]" :min="1" :max="f.value / 100" :step="0.01" :step-snapping="false" :format-options="{ maximumFractionDigits: 2 }" /></UFormField>
          <template v-else>
            <UFormField v-for="(t, i) in texts[f.key]" :key="i" :label="f.value.length > 1 ? `${f.label} ${i + 1}` : f.label" :help="`${count(t)} ${count(t) === 1 ? 'word' : 'words'}. ${f.help}`"><UTextarea v-model="texts[f.key]![i]" class="w-full" :rows="6" :maxlength="f.max" autoresize /></UFormField>
          </template>
        </template>
        <div class="flex gap-2">
          <UButton label="Change it" :loading="doing === 'edit'" :disabled="!typed" @click="send('edit')" />
          <UButton label="Back" color="neutral" variant="ghost" @click="back" />
        </div>
      </div>
      <div v-else-if="mode === 'decline'" class="space-y-2">
        <UFormField label="Why not" help="Kept with it. Leave a guest's name and number out."><UTextarea v-model="reason" class="w-full" :rows="2" maxlength="300" autofocus /></UFormField>
        <div class="flex gap-2">
          <UButton label="Decline" color="neutral" :loading="doing === 'decline'" :disabled="reason.trim().length < 3" @click="send('decline')" />
          <UButton label="Back" color="neutral" variant="ghost" @click="back" />
        </div>
      </div>
      <div v-else class="space-y-2">
        <p v-if="item.cannot" class="text-sm text-muted">{{ item.cannot }}</p>
        <div class="flex flex-wrap gap-2">
          <UButton v-if="!item.cannot" label="Approve" :loading="doing === 'approve'" @click="send('approve')" />
          <UButton v-if="item.fields.length" label="Change" color="neutral" variant="outline" :disabled="!!doing" @click="change" />
          <UButton :label="item.mine && item.door ? 'Take it back' : 'Decline'" color="neutral" variant="outline" :disabled="!!doing" @click="mode = 'decline'" />
        </div>
      </div>
    </template>
  </li>
</template>
