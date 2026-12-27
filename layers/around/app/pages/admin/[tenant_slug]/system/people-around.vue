<script setup lang="ts">
/**
 * System → People around (#982, D409): the reports waiting to be read, oldest
 * first, and those that were. Opening one shows its chat and is audited; then
 * whoever it is about is seen again or kept off, with two-step sign-in and a
 * reason. Sys-admins only (server middleware and the API both check). The
 * switch and the numbers are in System → Planner.
 */
import { leftOutWords } from '../../../../../shared/utils/aroundChat'
import type { ReportCard, ReportChat } from '../../../../../server/utils/aroundReports'

const toast = useToast()
const { data, refresh, pending, error } = await useFetch<{ waiting: ReportCard[], read: ReportCard[] }>('/api/admin/around/reports', { key: 'admin-around-reports' })
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
const OUTCOME = { back: 'Seen again', off: 'Kept off' } as const

const chat = ref<ReportChat | null>(null)
const opening = ref('')
const outcome = ref<'back' | 'off' | ''>('')
const note = ref('')
const saving = ref(false)
const problem = ref('')
async function open(id: string) {
  opening.value = id
  try {
    chat.value = await $fetch<ReportChat>(`/api/admin/around/reports/${id}`)
    outcome.value = ''
    note.value = ''
    problem.value = ''
    void refresh()
  }
  catch (e) {
    toast.add({ title: 'That report didn\'t open', description: (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'Try again in a moment.', color: 'error' })
  }
  finally {
    opening.value = ''
  }
}
async function settle() {
  if (!chat.value || !outcome.value) return
  saving.value = true
  problem.value = ''
  try {
    chat.value = await $fetch<ReportChat>(`/api/admin/around/reports/${chat.value.id}`, { method: 'POST', body: { outcome: outcome.value, note: note.value } })
    toast.add({ title: outcome.value === 'off' ? `Kept off: ${chat.value.about.firstName || 'they'} won't be seen in People around` : chat.value.hidden ? `Saved. ${chat.value.about.firstName || 'They'} stay hidden: another report about them waits, or kept them off` : `${chat.value.about.firstName || 'They'} can be seen again`, color: 'success' })
    outcome.value = ''
    await refresh()
  }
  catch (e) {
    problem.value = (e as { data?: { message?: string, statusMessage?: string } }).data?.statusMessage ?? 'That didn\'t save. Try again.'
  }
  finally {
    saving.value = false
  }
}
/** A wrong "Kept off" can be put right; "Seen again" can't be turned round without a new report */
const canSettle = computed(() => !!chat.value && chat.value.outcome !== 'back')
const choices = computed(() => [
  { value: 'back', label: 'Let others see them again', description: 'Whoever reported them has blocked them, so those two never meet here again.' },
  ...(chat.value?.outcome === 'off' ? [] : [{ value: 'off', label: 'Keep them off People around', description: 'On this trip and any other they book with the same number or email. Their bookings stand.' }])
])
const lists = computed(() => [
  { key: 'waiting', title: 'Waiting to be read', none: 'Nothing is waiting.', items: data.value?.waiting ?? [] },
  { key: 'read', title: 'Read', none: 'None yet.', items: data.value?.read ?? [] }
])
</script>

<template>
  <div class="space-y-6 p-4">
    <div class="flex items-start justify-between gap-4">
      <div class="space-y-1">
        <h1 class="text-xl font-semibold text-highlighted">People around</h1>
        <p class="max-w-3xl text-sm text-muted">
          Chats that guests have reported. Whoever is reported is hidden from everyone until one of you has read the chat and chosen what happens. Each opening is kept on record, with who opened it. Phone numbers, emails and links were never kept.
        </p>
      </div>
      <UButton icon="i-lucide-refresh-cw" variant="ghost" :loading="pending" aria-label="Refresh" @click="refresh()" />
    </div>

    <UAlert v-if="error" color="error" variant="subtle" title="The reports didn't load" :description="error.statusMessage || 'Try again in a moment.'" />

    <template v-else>
      <UCard v-for="l in lists" :key="l.key">
        <template #header><h2 class="font-semibold text-highlighted">{{ l.title }}<template v-if="l.items.length"> ({{ l.items.length }})</template></h2></template>
        <p v-if="!l.items.length" class="text-sm text-muted">{{ l.none }}</p>
        <ul v-else class="divide-y divide-default">
          <li v-for="r in l.items" :key="r.id" class="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
            <div class="min-w-0">
              <p><b class="text-highlighted">{{ r.reason }}</b></p>
              <p class="text-muted">About {{ r.about.firstName || 'someone since forgotten' }}, {{ r.about.code }} · from {{ r.by.firstName || 'someone since forgotten' }}, {{ r.by.code }} · {{ when(r.at) }}</p>
              <p v-if="r.outcome" class="text-muted">{{ OUTCOME[r.outcome] }}, {{ when(r.decidedAt!) }}<template v-if="r.decidedBy">, by {{ r.decidedBy }}</template>. {{ r.note }}</p>
            </div>
            <UButton :label="r.outcome ? 'Open' : 'Read the chat'" :variant="r.outcome ? 'outline' : 'solid'" :loading="opening === r.id" :aria-label="`${r.outcome ? 'Open' : 'Read the chat'}: ${r.reason}, about ${r.about.firstName || r.about.code}`" @click="open(r.id)" />
          </li>
        </ul>
      </UCard>
    </template>

    <USlideover :open="!!chat" :title="chat ? chat.reason : ''" :description="chat ? `${chat.by.firstName || 'Someone'} reported ${chat.about.firstName || 'someone'}, ${when(chat.at)}` : ''" @update:open="(o: boolean) => { if (!o) chat = null }">
      <template #body>
        <div v-if="chat" class="space-y-4 text-sm">
          <p v-if="chat.others" class="font-semibold text-highlighted">{{ chat.others }} other {{ chat.others === 1 ? 'report' : 'reports' }} about the same person.</p>
          <p v-if="!chat.hides && !chat.outcome" class="text-muted">This one doesn't hide them: the last report by the same guest about them came to nothing.</p>
          <ol v-if="chat.messages.length" class="space-y-2" aria-label="The chat">
            <li v-for="m in chat.messages" :key="m.id" class="rounded-md border p-3" :class="m.reported ? 'border-error' : 'border-default'">
              <p class="text-xs text-muted"><b class="text-highlighted">{{ (m.from === 'about' ? chat.about.firstName : chat.by.firstName) || 'Someone' }}</b>, {{ when(m.at) }}<template v-if="m.reported"> · <b class="text-highlighted">the message reported</b></template></p>
              <p class="mt-1 whitespace-pre-line break-words text-highlighted">{{ m.text }}</p>
              <p v-if="m.left.length" class="mt-1 text-xs text-muted">They wrote {{ leftOutWords(m.left) }}, which was taken out.</p>
            </li>
          </ol>
          <p v-else class="text-muted">{{ chat.chat ? 'Nothing was written: it was reported from the top of the chat.' : 'The chat has been cleared.' }}</p>

          <form v-if="canSettle" class="space-y-3 border-t border-default pt-4" @submit.prevent="settle">
            <URadioGroup v-model="outcome" :items="choices" :legend="`What happens to ${chat.about.firstName || 'them'}?`" />
            <UFormField label="Why" help="A few words for the others who read reports. No names or numbers." required><UTextarea v-model="note" class="w-full" :rows="2" :maxlength="500" /></UFormField>
            <UAlert v-if="problem" color="error" variant="subtle" :title="problem" />
            <UButton type="submit" label="Save" :loading="saving" :disabled="!outcome || note.trim().length < 3" />
          </form>
          <p v-else-if="chat.outcome" class="border-t border-default pt-4 text-muted">{{ OUTCOME[chat.outcome] }}. {{ chat.note }}</p>
        </div>
      </template>
    </USlideover>
  </div>
</template>
