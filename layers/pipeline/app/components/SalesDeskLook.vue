<script setup lang="ts">
/** Asks the Sales desk to look now instead of at 27 minutes past (#1096) */
const toast = useToast()
const busy = ref(false)
async function look() {
  busy.value = true
  try {
    await $fetch('/api/admin/sales-desk/look', { method: 'POST' })
    toast.add({ title: 'The Sales desk is looking', description: 'What it drafts is in System → Approvals within a few minutes. Switched off, it does nothing.', color: 'success' })
  }
  catch (e) {
    toast.add({ title: 'Not started', description: (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'Try again in a moment.', color: 'error' })
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-default p-4 text-sm">
    <p class="min-w-0 max-w-2xl text-muted">Each hour the AI Sales desk drafts the follow-ups that fell due and the quotes asked for, and once a week who to write to next. It sends nothing.</p>
    <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="Look now" :loading="busy" @click="look" />
  </div>
</template>
