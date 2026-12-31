<script setup lang="ts">
/**
 * Where our answer to a guest's words is, on Catalogue → Ratings (#1098,
 * D492). A sys-admin copies an approved one here, says it was sent, or asks
 * again for one that was declined. Nothing is sent from here.
 */
import type { ShownReply } from '../../server/utils/reviewReplyWork'

const props = defineProps<{ reply: ShownReply, code: string, canAct: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()
const busy = ref('')
const problem = ref('')
const byHand = ref('')
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
const said = (e: unknown) => (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'Try again in a moment.'
async function act(action: 'sent' | 'ask') {
  busy.value = action
  problem.value = ''
  try {
    await $fetch(`/api/admin/review-replies/${props.reply.id}`, { method: 'POST', body: { action } })
    toast.add({ title: action === 'sent' ? 'Noted as sent' : 'Back in Approvals', description: action === 'sent' ? undefined : 'Change it, approve it or decline it there.', color: 'success' })
  }
  catch (e) { problem.value = said(e) }
  finally {
    busy.value = ''
    emit('changed')
  }
}
async function copy() {
  busy.value = 'copy'
  problem.value = ''
  byHand.value = ''
  try {
    const asked = $fetch<{ messages: string[] }>(`/api/admin/approvals/${props.reply.approval}/words`).then(r => r.messages[0] ?? '')
    // Safari copies only within the tap itself, so the browser is handed the words to come
    const copied = 'ClipboardItem' in window && navigator.clipboard?.write
      ? navigator.clipboard.write([new ClipboardItem({ 'text/plain': asked.then(t => new Blob([t], { type: 'text/plain' })) })])
      : asked.then(t => navigator.clipboard.writeText(t))
    copied.catch(() => {})
    const text = await asked
    try {
      await copied
      toast.add({ title: 'Copied', description: 'Nothing was sent. Paste it where you write to them; their number is on the booking.', color: 'success' })
    }
    catch { byHand.value = text }
  }
  catch (e) {
    problem.value = said(e)
    emit('changed')
  }
  finally { busy.value = '' }
}
</script>

<template>
  <div class="flex flex-col gap-2 text-sm" :data-reply="reply.state">
    <p v-if="reply.state === 'to_ask'" class="text-muted">
      Not answered yet.
    </p>
    <p v-else-if="reply.state === 'waiting'" class="text-muted">
      An answer to them waits for a yes<template v-if="canAct"> in <NuxtLink to="/admin/82brands/system/approvals" class="underline">System → Approvals</NuxtLink></template>.
    </p>
    <p v-else-if="reply.state === 'sent'" class="text-muted">
      Answered {{ when(reply.sentAt!) }}<template v-if="reply.by">, {{ reply.by }}</template>.
    </p>
    <p v-else-if="reply.state === 'declined'" class="text-muted">
      No answer goes to them<template v-if="reply.reason">: {{ reply.reason }}</template>
    </p>
    <p v-else>
      The answer to booking {{ code }} is approved. Nobody has sent it yet.
    </p>
    <div v-if="canAct && (reply.state === 'ready' || reply.state === 'declined')" class="flex flex-wrap gap-2">
      <template v-if="reply.state === 'ready'">
        <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-copy" label="Copy the answer" :loading="busy === 'copy'" :disabled="!!busy" :aria-label="`Copy the answer: booking ${code}`" @click="copy" />
        <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-check" label="I sent it" :loading="busy === 'sent'" :disabled="!!busy" :aria-label="`I sent it: booking ${code}`" @click="act('sent')" />
        <UButton size="sm" color="neutral" variant="ghost" label="Don't send this one" :loading="busy === 'ask'" :disabled="!!busy" :aria-label="`Don't send this one: booking ${code}`" @click="act('ask')" />
      </template>
      <UButton v-else size="sm" color="neutral" variant="ghost" label="Answer them after all" :loading="busy === 'ask'" :disabled="!!busy" :aria-label="`Answer them after all: booking ${code}`" @click="act('ask')" />
    </div>
    <UFormField v-if="byHand" label="Your browser didn't allow it" help="Select the words and copy them."><UTextarea :model-value="byHand" class="w-full" readonly autoresize :rows="4" /></UFormField>
    <p v-if="problem" class="text-error" role="alert">
      {{ problem }}
    </p>
  </div>
</template>
