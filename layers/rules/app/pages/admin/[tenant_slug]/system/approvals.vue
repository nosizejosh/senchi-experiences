<script setup lang="ts">
/**
 * System → Approvals (#1090, D451): one place for whatever waits for a yes,
 * from a rule's playbook, an AI desk or a person. Sys-admins only (server
 * middleware and the API both check). docs/manual/76-playbooks.md
 */
import type { Inbox } from '../../../../../server/approvals/approvals'

const toast = useToast()
const { data: latest, refresh, pending, error } = useFetch<Inbox>('/api/admin/approvals', { key: 'admin-approvals' })
/** The last one that came: a refresh that fails takes nothing away, least of all words being typed (#1271) */
const data = shallowRef<Inbox | null>(latest.value ?? null)
watch(latest, (v) => { if (v) data.value = v })
/** What was being typed on one that somebody else answered meanwhile */
const lost = ref<Array<{ title: string, texts: string[] }>>([])
// Somebody else may answer, or a rule may ask, while this is open
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => { timer = setInterval(() => { if (!document.hidden) refresh() }, 60_000) })
onUnmounted(() => clearInterval(timer))

const asking = ref(false)
const settings = ref(false)
const ask = reactive({ reference: '', cedis: null as number | null, why: '' })
const busy = ref(false)
const problem = ref('')
async function send() {
  busy.value = true
  problem.value = ''
  try {
    await $fetch('/api/admin/approvals', { method: 'POST', body: { kind: 'refund', input: { reference: ask.reference, amountPesewas: Math.round((ask.cedis ?? 0) * 100) }, why: ask.why } })
    toast.add({ title: 'Asked', description: 'Nothing goes back until somebody else approves it.', color: 'success' })
    asking.value = false
    Object.assign(ask, { reference: '', cedis: null, why: '' })
    await refresh()
  }
  catch (e) {
    problem.value = (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'Try again in a moment.'
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="space-y-6 p-4">
    <div class="flex items-start justify-between gap-4">
      <div class="space-y-1">
        <h1 class="text-xl font-semibold text-highlighted">Approvals</h1>
        <p class="max-w-3xl text-sm text-muted">What waits for a yes. Approving does what is written and nothing else, and needs two-step sign-in. If something has changed since, nothing is done and you read it again.</p>
      </div>
      <UButton icon="i-lucide-refresh-cw" variant="ghost" :loading="pending" aria-label="Refresh" @click="refresh()" />
    </div>
    <div class="flex flex-wrap gap-2">
      <UButton label="Ask for a refund" icon="i-lucide-undo-2" color="neutral" variant="outline" @click="asking = true" />
      <UButton label="How long they wait" icon="i-lucide-settings-2" color="neutral" variant="ghost" @click="settings = true" />
    </div>

    <UAlert v-if="error" color="error" variant="subtle" title="The approvals didn't load" :description="`${error.statusMessage || 'Try again in a moment.'}${data ? ' This is the list as it was.' : ''}`" />
    <UAlert v-for="(l, i) in lost" :key="i" color="warning" variant="subtle" :title="`${l.title}: answered while you were typing`" close @update:open="lost.splice(i, 1)">
      <template #description>
        <p>Your words weren't saved. Copy them if you still need them.</p>
        <UTextarea v-for="(t, n) in l.texts" :key="n" :model-value="t" class="mt-2 w-full" readonly autoresize aria-label="What you typed" />
      </template>
    </UAlert>
    <template v-if="data">
      <section class="space-y-2" aria-labelledby="approvals-waiting">
        <h2 id="approvals-waiting" class="text-base font-semibold text-highlighted">Waiting ({{ data.waiting.length }})</h2>
        <ul v-if="data.waiting.length" class="divide-y divide-default rounded-lg border border-default"><ApprovalItem v-for="a in data.waiting" :key="a.id" :item="a" @changed="refresh()" @lost="l => lost.push(l)" /></ul>
        <p v-else class="text-sm text-muted">Nothing waits for a yes.</p>
      </section>
      <section v-if="data.before.length" class="space-y-2" aria-labelledby="approvals-before">
        <h2 id="approvals-before" class="text-base font-semibold text-highlighted">Answered</h2>
        <ul class="divide-y divide-default rounded-lg border border-default"><ApprovalItem v-for="a in data.before" :key="a.id" :item="a" @changed="refresh()" /></ul>
      </section>
    </template>
    <p v-else-if="!error" class="text-sm text-muted">Loading…</p>

    <USlideover v-model:open="asking" title="Ask for a refund" description="For money back beyond what the booking's terms give. Somebody else approves it." :ui="{ content: 'max-w-md' }">
      <template #body>
        <form class="space-y-4" @submit.prevent="send">
          <UFormField label="Payment reference" help="On the booking, beside the payment: SNCH-7KQ2MD-1"><UInput v-model="ask.reference" class="w-full" autocomplete="off" required /></UFormField>
          <UFormField label="Amount, GH₵"><UInputNumber v-model="ask.cedis" :min="1" :step="0.01" :step-snapping="false" :format-options="{ maximumFractionDigits: 2 }" class="w-full" /></UFormField>
          <UFormField label="Why" help="Whoever approves it reads this. Leave the guest's name and number out."><UTextarea v-model="ask.why" class="w-full" :rows="3" maxlength="300" required /></UFormField>
          <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
          <UButton type="submit" label="Ask" :loading="busy" :disabled="!ask.reference.trim() || !ask.cedis || ask.why.trim().length < 3" />
        </form>
      </template>
    </USlideover>
    <USlideover v-model:open="settings" title="How long they wait" description="Nothing is done after it runs out." :ui="{ content: 'max-w-xl' }">
      <template #body><AdminRuleSettings group="approvals" /></template>
    </USlideover>
  </div>
</template>
