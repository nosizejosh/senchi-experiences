<script setup lang="ts">
/**
 * System → Gift cards and codes → Founding guests (#65, D282): invitations
 * for a host's first weeks, each good for one booking. The rules are in
 * Settings; the codes are sent by hand, and nothing is kept about who has one.
 */
interface Row { code: string, active: boolean, since: string, booking: string | null, status: string | null }
interface Answer { settings: { enabled: boolean, percentOff: number, startsOn: string | null, until: string | null, weeks: number, maxStays: number, asks: string }, stays: number, codes: Row[] }
const toast = useToast()
const { data, refresh } = await useFetch<Answer>('/api/admin/founding-codes', { key: 'admin-founding' })
const problem = (e: unknown) => (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'Something went wrong'
const day = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

const making = ref<{ count: number, reason: string } | null>(null)
const made = ref<string[]>([])
const busy = ref(false)
async function make() {
  busy.value = true
  try {
    made.value = (await $fetch<{ codes: string[] }>('/api/admin/founding-codes', { method: 'POST', body: making.value! })).codes
    making.value = null
    await refresh()
  }
  catch (e) { toast.add({ title: 'Not made', description: problem(e), color: 'error' }) }
  finally { busy.value = false }
}
const changing = ref<{ row: Row, reason: string } | null>(null)
async function change() {
  busy.value = true
  try {
    await $fetch(`/api/admin/founding-codes/${changing.value!.row.code}`, { method: 'PATCH', body: { active: !changing.value!.row.active, reason: changing.value!.reason } })
    changing.value = null
    await refresh()
  }
  catch (e) { toast.add({ title: 'Not changed', description: problem(e), color: 'error' }) }
  finally { busy.value = false }
}
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.add({ title: 'Copied' })
  }
  catch { /* the codes are on the page */ }
}
</script>

<template>
  <section v-if="data" class="space-y-4" aria-label="Founding guests">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="max-w-3xl text-sm text-muted">
        Invitations for the first {{ data.settings.weeks }} weeks: {{ data.settings.percentOff }}% off one of the host's own rooms, one booking each, {{ data.settings.maxStays }} stays in all.
        <template v-if="data.settings.startsOn && data.settings.until">For arrivals from {{ day(data.settings.startsOn) }} to {{ day(data.settings.until) }}.</template>
        {{ data.settings.enabled ? '' : 'Founding guest codes are off: turn them on in Settings.' }}
      </p>
      <UButton label="Make invitations" icon="i-lucide-plus" @click="making = { count: 5, reason: '' }" />
    </div>
    <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
      <div class="rounded-lg border border-default p-3"><p class="text-xs text-muted">Founding stays taken</p><p class="text-lg font-semibold">{{ data.stays }} of {{ data.settings.maxStays }}</p></div>
      <div class="rounded-lg border border-default p-3"><p class="text-xs text-muted">Invitations not used</p><p class="text-lg font-semibold">{{ data.codes.filter(c => c.active && !c.booking).length }}</p></div>
    </div>
    <div v-if="made.length" class="space-y-2 rounded-lg border border-default p-4" role="status">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-sm font-medium">{{ made.length }} new {{ made.length === 1 ? 'invitation' : 'invitations' }}, to send yourself</p>
        <UButton size="xs" color="neutral" variant="outline" icon="i-lucide-copy" label="Copy all" @click="copy(made.join('\n'))" />
      </div>
      <p class="break-words font-mono text-sm">{{ made.join(' ') }}</p>
    </div>
    <p v-if="!data.codes.length" class="rounded-lg border border-default p-4 text-sm text-muted">No invitations yet.</p>
    <ul v-else class="divide-y divide-default rounded-lg border border-default text-sm">
      <li v-for="c in data.codes" :key="c.code" class="flex flex-wrap items-center justify-between gap-2 p-3">
        <span class="min-w-0"><span class="font-mono font-medium">{{ c.code }}</span> · made {{ c.since }}<span v-if="!c.active" class="text-muted"> · off</span></span>
        <span class="flex flex-wrap items-center gap-2">
          <span class="text-muted">{{ c.booking ? `used by ${c.booking} (${c.status})` : 'not used' }}</span>
          <UButton v-if="!c.booking" size="xs" color="neutral" variant="ghost" :label="c.active ? 'Turn off' : 'Turn on'" @click="changing = { row: c, reason: '' }" />
        </span>
      </li>
    </ul>
    <p class="text-xs text-muted">Keep your own list of who has which code: nothing about them is stored here. Guests are told what we ask in return: “{{ data.settings.asks }}”</p>

    <UModal :open="!!making" title="Make invitations" @update:open="v => { if (!v) making = null }">
      <template #body>
        <div v-if="making" class="space-y-3">
          <UFormField label="How many"><UInputNumber v-model="making.count" :min="1" :max="50" /></UFormField>
          <UFormField label="Why"><UInput v-model="making.reason" class="w-full" maxlength="300" /></UFormField>
          <p class="text-sm text-muted">Nothing is sent. Copy the codes and send them yourself.</p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="making = null" />
          <UButton label="Make them" :loading="busy" :disabled="(making?.reason.trim().length ?? 0) < 3" @click="make" />
        </div>
      </template>
    </UModal>
    <UModal :open="!!changing" :title="changing?.row.active ? 'Turn this invitation off?' : 'Turn this invitation on?'" @update:open="v => { if (!v) changing = null }">
      <template #body>
        <UFormField v-if="changing" :label="`Why (${changing.row.code})`"><UInput v-model="changing.reason" class="w-full" maxlength="300" /></UFormField>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="changing = null" />
          <UButton :label="changing?.row.active ? 'Turn off' : 'Turn on'" :loading="busy" :disabled="(changing?.reason.trim().length ?? 0) < 3" @click="change" />
        </div>
      </template>
    </UModal>
  </section>
</template>
