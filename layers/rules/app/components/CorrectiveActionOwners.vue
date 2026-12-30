<script setup lang="ts">
/** Who has the records of each kind (#1126): one choice a kind, saved together with a reason and two-step sign-in */
interface Owners { kinds: Array<{ kind: string, label: string, opens: string, owner: string, lapsed: boolean }>, people: Array<{ id: string, name: string }>, updatedAt: string | null, history: Array<{ id: string, at: string, by: string, reason: string, changes: Array<{ label: string, before: string, after: string }> }> }
const emit = defineEmits<{ saved: [] }>()
const toast = useToast()
// Waited for, so the choices drawn on the server are the ones the browser starts from
const { data, refresh, error } = await useFetch<Owners>('/api/admin/corrective-actions/owners', { key: 'admin-corrective-owners' })
const draft = ref<Record<string, string>>({})
const reset = () => { draft.value = Object.fromEntries((data.value?.kinds ?? []).map(k => [k.kind, k.owner])) }
watch(data, reset, { immediate: true })
const people = computed(() => (data.value?.people ?? []).map(p => ({ value: p.id, label: p.name })))
const changed = computed(() => (data.value?.kinds ?? []).some(k => draft.value[k.kind] !== k.owner))
const reason = ref('')
const busy = ref(false)
const problem = ref('')
async function save() {
  busy.value = true
  problem.value = ''
  try {
    await $fetch('/api/admin/corrective-actions/owners', { method: 'PUT', body: { owners: draft.value, reason: reason.value, basedOn: data.value?.updatedAt ?? null } })
    toast.add({ title: 'Saved', description: 'They have the open ones too.', color: 'success' })
    reason.value = ''
    await refresh()
    emit('saved')
  }
  catch (e) {
    problem.value = (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'That didn\'t save. Try again.'
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <section v-if="data" class="space-y-4 rounded-lg border border-default p-4" aria-labelledby="corrective-owners">
    <div class="space-y-1">
      <h2 id="corrective-owners" class="text-base font-semibold text-highlighted">Who has which records</h2>
      <p class="max-w-3xl text-sm text-muted">They are told when one opens, runs late or needs checking. Changes need two-step sign-in and a reason.</p>
    </div>
    <div class="grid gap-4 md:grid-cols-2">
      <UFormField v-for="k in data.kinds" :key="k.kind" :label="k.label" :help="k.lapsed ? 'Whoever had these is no longer a sys-admin, so the platform\'s owner has them.' : k.opens" :name="`owner-${k.kind}`"><USelect v-model="draft[k.kind]" :items="people" class="w-full" /></UFormField>
    </div>
    <div v-if="changed" class="space-y-3">
      <UFormField label="Why" help="Kept in the history"><UTextarea v-model="reason" class="w-full" :rows="2" maxlength="300" /></UFormField>
      <div class="flex gap-2">
        <UButton label="Save" :loading="busy" :disabled="reason.trim().length < 3" @click="save" />
        <UButton label="Undo changes" color="neutral" variant="ghost" @click="reset" />
      </div>
    </div>
    <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
    <details v-if="data.history.length" class="text-sm">
      <summary class="cursor-pointer text-muted">History ({{ data.history.length }})</summary>
      <ul class="mt-2 divide-y divide-default rounded-lg border border-default">
        <li v-for="h in data.history" :key="h.id" class="p-3"><span class="font-medium">{{ h.at.slice(0, 16).replace('T', ' ') }}</span> · {{ h.by }} · “{{ h.reason }}”<span class="block text-xs text-muted">{{ h.changes.map(c => `${c.label}: ${c.before} → ${c.after}`).join(' · ') }}</span></li>
      </ul>
    </details>
  </section>
  <p v-else-if="error" class="text-sm text-error">Couldn't load who has which: {{ error.statusMessage ?? error.message }}</p>
</template>
