<script setup lang="ts">
/** One task a rule wrote (#1089, D449): what was crossed, what acting on it does, and Do it, Decline or Undo */
import type { ShownRun } from '../../server/playbooks/run'

const props = defineProps<{ run: ShownRun }>()
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()
const route = useRoute()
const busy = ref(false)
const declining = ref(false)
const reason = ref('')
const problem = ref('')
const COLOUR = { open: 'warning', waiting: 'info', acting: 'info', failed: 'error', done: 'success' } as Record<string, 'warning' | 'info' | 'error' | 'success'>
const when = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

async function ask(what: 'accept' | 'decline' | 'undo') {
  busy.value = true
  problem.value = ''
  try {
    const r = await $fetch<{ status: string, result?: string }>(`/api/admin/playbooks/runs/${props.run.id}/${what}`, { method: 'POST', body: what === 'decline' ? { reason: reason.value } : {} })
    toast.add({ title: r.status === 'failed' ? 'It didn\'t work' : r.status === 'waiting' ? 'Asked for again' : what === 'accept' ? 'Done' : what === 'undo' ? 'Undone' : 'Declined', description: r.result ?? undefined, color: r.status === 'failed' ? 'error' : 'success' })
    declining.value = false
    emit('changed')
  }
  catch (e) {
    problem.value = (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'Try again in a moment.'
    // Changed or answered meanwhile: what is there now is what to read
    if ((e as { status?: number }).status === 409) emit('changed')
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <li class="space-y-2 p-3" :data-rule-run="run.id" :data-status="run.status">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <p class="min-w-0 font-medium text-highlighted"><span class="font-mono text-sm">{{ run.rule }}</span> {{ run.title }}</p>
      <UBadge :label="run.words" :color="COLOUR[run.status] ?? 'neutral'" variant="subtle" />
    </div>
    <p v-for="w in run.why" :key="w" class="text-sm">{{ w }}</p>
    <p v-if="run.will && ['open', 'waiting', 'failed'].includes(run.status)" class="text-sm text-muted">{{ run.will }}</p>
    <p v-if="run.result" class="text-sm" :class="run.status === 'failed' ? 'text-error' : 'text-muted'">{{ run.result }}</p>
    <p v-if="run.reason" class="text-sm text-muted">Why not: {{ run.reason }}</p>
    <p class="text-xs text-muted">{{ when(run.at) }}<template v-if="run.by"> · {{ run.by }}</template><template v-else-if="run.status === 'done'"> · by itself</template><template v-if="run.over && run.status === 'done'"> · the number is back inside its limit</template></p>
    <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
    <div v-if="declining" class="space-y-2">
      <UFormField label="Why not" help="Kept, so the rule's level can be judged on it"><UTextarea v-model="reason" class="w-full" :rows="2" maxlength="300" autofocus /></UFormField>
      <div class="flex gap-2">
        <UButton label="Decline" color="neutral" :loading="busy" :disabled="reason.trim().length < 3" @click="ask('decline')" />
        <UButton label="Back" color="neutral" variant="ghost" @click="declining = false" />
      </div>
    </div>
    <div v-else class="flex flex-wrap gap-2">
      <template v-if="run.status === 'open' || run.status === 'failed'">
        <UButton :label="run.status === 'failed' ? 'Try again' : 'Do it'" :loading="busy" @click="ask('accept')" />
        <UButton label="Decline" color="neutral" variant="outline" :disabled="busy" @click="declining = true" />
      </template>
      <UButton v-if="run.status === 'waiting'" label="Open Approvals" :to="`/admin/${route.params.tenant_slug}/system/approvals`" color="neutral" variant="outline" />
      <UButton v-if="run.status === 'done'" label="Undo" icon="i-lucide-undo-2" color="neutral" variant="outline" :loading="busy" @click="ask('undo')" />
    </div>
  </li>
</template>
