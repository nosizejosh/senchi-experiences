<script setup lang="ts">
/**
 * One thing waiting for a yes (#1090, D451): what will happen, why, and
 * Approve, Change or Decline. It sends back the seal it was shown with, so a
 * yes is only ever to these words.
 */
import type { ShownApproval } from '../../server/approvals/approvals'

const props = defineProps<{ item: ShownApproval }>()
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()
const doing = ref<'approve' | 'edit' | 'decline' | null>(null)
const mode = ref<'read' | 'edit' | 'decline'>('read')
const reason = ref('')
const cedis = ref<Record<string, number>>({})
const problem = ref('')
const waiting = computed(() => props.item.status === 'waiting')
const COLOUR = { waiting: 'warning', doing: 'info', approved: 'success', failed: 'error', unsure: 'error' } as Record<string, 'warning' | 'info' | 'success' | 'error'>
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
const money = (pesewas: number) => `GH₵${(pesewas / 100).toLocaleString('en-GB', { minimumFractionDigits: pesewas % 100 ? 2 : 0 })}`
const changedFrom = computed(() => props.item.fields.filter(f => f.was != null && f.was !== f.value))
function change() {
  cedis.value = Object.fromEntries(props.item.fields.map(f => [f.key, f.value / 100]))
  problem.value = ''
  mode.value = 'edit'
}
async function send(what: 'approve' | 'edit' | 'decline') {
  doing.value = what
  problem.value = ''
  const seal = props.item.seal
  try {
    const body = what === 'approve' ? { seal } : what === 'edit' ? { seal, change: Object.fromEntries(props.item.fields.map(f => [f.key, Math.round((cedis.value[f.key] ?? 0) * 100)])) } : { reason: reason.value }
    const r = await $fetch<{ status?: string, result?: string }>(`/api/admin/approvals/${props.item.id}/${what}`, { method: 'POST', body })
    const bad = r.status === 'failed' || r.status === 'unsure'
    toast.add({ title: bad ? 'It was approved, and needs a look' : what === 'approve' ? 'Approved' : what === 'edit' ? 'Changed. Read it, then approve it' : 'Declined', description: r.result || undefined, color: bad ? 'error' : 'success' })
    mode.value = 'read'
    emit('changed')
  }
  catch (e) {
    problem.value = (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'Try again in a moment.'
    // Changed, answered or run out meanwhile: what is there now is what to read
    if ((e as { status?: number }).status === 409) { mode.value = 'read'; emit('changed') }
  }
  finally {
    doing.value = null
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
    <p v-if="item.will && ['waiting', 'doing', 'approved'].includes(item.status)" class="text-sm">{{ item.will }}</p>
    <dl class="text-sm text-muted">
      <div><dt class="inline font-medium">Why:</dt> <dd class="inline">{{ item.why.join(' ') }}</dd></div>
      <div><dt class="inline font-medium">Asked by:</dt> <dd class="inline">{{ item.from }}, {{ when(item.at) }}</dd></div>
      <div v-for="f in changedFrom" :key="f.key"><dt class="inline font-medium">Changed:</dt> <dd class="inline">{{ f.label.toLowerCase() }} from {{ money(f.was!) }} to {{ money(f.value) }}<template v-if="item.editedBy">, by {{ item.editedBy }}</template></dd></div>
      <div v-if="item.reason"><dt class="inline font-medium">Why not:</dt> <dd class="inline">{{ item.reason }}</dd></div>
      <div v-if="waiting"><dt class="inline font-medium">Runs out:</dt> <dd class="inline">{{ when(item.expiresAt) }}, Ghana time</dd></div>
      <div v-else-if="item.decidedAt"><dt class="inline font-medium">Answered:</dt> <dd class="inline">{{ when(item.decidedAt) }}<template v-if="item.by">, {{ item.by }}</template></dd></div>
    </dl>
    <p v-if="item.result" class="text-sm" :class="['failed', 'unsure'].includes(item.status) ? 'text-error' : 'text-muted'">{{ item.result }}</p>
    <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>

    <template v-if="waiting">
      <div v-if="mode === 'edit'" class="space-y-2">
        <UFormField v-for="f in item.fields" :key="f.key" :label="`${f.label}, GH₵`" :help="f.help"><UInputNumber v-model="cedis[f.key]" :min="1" :max="f.value / 100" :step="0.01" :step-snapping="false" :format-options="{ maximumFractionDigits: 2 }" /></UFormField>
        <div class="flex gap-2">
          <UButton label="Change it" :loading="doing === 'edit'" @click="send('edit')" />
          <UButton label="Back" color="neutral" variant="ghost" @click="mode = 'read'" />
        </div>
      </div>
      <div v-else-if="mode === 'decline'" class="space-y-2">
        <UFormField label="Why not" help="Kept with it. Leave a guest's name and number out."><UTextarea v-model="reason" class="w-full" :rows="2" maxlength="300" autofocus /></UFormField>
        <div class="flex gap-2">
          <UButton label="Decline" color="neutral" :loading="doing === 'decline'" :disabled="reason.trim().length < 3" @click="send('decline')" />
          <UButton label="Back" color="neutral" variant="ghost" @click="mode = 'read'" />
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
