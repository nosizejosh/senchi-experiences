<script setup lang="ts">
/**
 * WhatsApp in System → Reminders (#43, D299): on or off and what is still
 * missing, how the last 30 days' messages did, and each template with Meta's
 * word on it. Sys-admins only (the page and the API); sending templates to
 * Meta needs two-step sign-in. docs/manual/35-whatsapp.md
 */
interface Answer {
  on: boolean, enabled: boolean, missing: string[], standIn: boolean, live: boolean, concierge: boolean, canSubmit: boolean, asked: boolean
  templates: Array<{ name: string, to: 'guest' | 'partner' | 'team', when: string, preview: string, status: string | null }>
  counts: Record<string, number>, covered: number
}
const toast = useToast()
const { data, refresh, error } = await useFetch<Answer>('/api/admin/whatsapp', { key: 'admin-whatsapp' })
const STATUS: Record<string, { label: string, color: 'success' | 'warning' | 'error' | 'neutral' }> = {
  APPROVED: { label: 'Approved', color: 'success' }, PENDING: { label: 'With Meta', color: 'warning' }, IN_APPEAL: { label: 'With Meta', color: 'warning' },
  REJECTED: { label: 'Refused', color: 'error' }, PAUSED: { label: 'Paused by Meta', color: 'error' }, DISABLED: { label: 'Stopped by Meta', color: 'error' }, NOT_SENT: { label: 'Not sent yet', color: 'neutral' }
}
const toSend = computed(() => data.value?.templates.filter(t => t.status === 'NOT_SENT').length ?? 0)
const n = (...k: string[]) => k.reduce((sum, x) => sum + (data.value?.counts[x] ?? 0), 0)
const figures = computed(() => [
  { label: 'Delivered', value: n('delivered', 'read') }, { label: 'On their way', value: n('sent', 'sending', 'unclear') },
  { label: 'Not delivered', value: n('failed', 'no_address', 'not_configured') }, { label: 'Covered by a text', value: data.value?.covered ?? 0 }, { label: 'Held (not live)', value: n('held') }
])
/** Drawn only while open: a closed list's rows still take up room below the page */
const showing = ref(false)
const asking = ref(false)
const busy = ref(false)
async function send() {
  busy.value = true
  try {
    const r = await $fetch<{ sent: string[], refused: Array<{ name: string, why: string }> }>('/api/admin/whatsapp/templates', { method: 'POST', body: { confirm: true } })
    toast.add({ title: `${r.sent.length} sent to Meta`, description: r.refused.length ? `Refused: ${r.refused.map(x => `${x.name} (${x.why})`).join('; ')}` : 'Approval usually takes from minutes to a day.', color: r.refused.length ? 'warning' : 'success' })
    asking.value = false
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Not sent', description: (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'Something went wrong', color: 'error' })
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="space-y-4 rounded-lg border border-default p-4" aria-labelledby="whatsapp-card">
    <div class="flex flex-wrap items-center gap-2">
      <h2 id="whatsapp-card" class="text-sm font-semibold text-highlighted">WhatsApp</h2>
      <UBadge v-if="data" :color="data.on ? 'success' : 'neutral'" variant="subtle" :label="data.on ? 'On' : 'Off'" />
    </div>
    <p v-if="error" class="text-sm text-error">Could not load WhatsApp's settings: {{ error.statusMessage || error.message }}</p>
    <template v-if="data">
      <p v-if="!data.on" class="max-w-3xl text-sm text-muted">
        Off, so messages go by text and email as before.
        <template v-if="data.enabled">Still to set in Railway: <span class="font-mono">{{ data.missing.join(', ') }}</span>.</template>
        <template v-else>It needs the verified business number (#29), the <span class="font-mono">NUXT_WHATSAPP_*</span> settings and <span class="font-mono">NUXT_WHATSAPP_ENABLED=true</span> in Railway.</template>
      </p>
      <p v-else class="max-w-3xl text-sm text-muted">
        Guests and partners hear by WhatsApp first; a text goes when it isn't delivered.
        {{ data.live ? '' : 'Messages aren\'t live here, so only the allowlist gets them.' }}
        {{ data.concierge ? 'The concierge answers guests who write in.' : 'The concierge doesn\'t answer here: guests who write in go to the host\'s Inbox.' }}
        <b v-if="data.standIn">Stand-in for tests.</b>
      </p>
      <dl v-if="data.on" class="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div v-for="f in figures" :key="f.label">
          <dt class="text-xs text-muted">{{ f.label }}</dt>
          <dd class="text-lg font-semibold text-highlighted">{{ f.value }}</dd>
        </div>
      </dl>
      <p v-if="data.on" class="text-xs text-muted">The last 30 days.</p>

      <details class="text-sm" @toggle="e => showing = (e.target as HTMLDetailsElement).open">
        <summary class="cursor-pointer font-medium text-highlighted">Message templates ({{ data.templates.length }})</summary>
        <template v-if="showing">
          <p class="mt-2 max-w-3xl text-muted">Meta approves each one's words before it can be sent. {{ data.asked ? '' : 'Meta can\'t be asked yet, so their approval isn\'t shown.' }}</p>
          <ul class="mt-3 divide-y divide-default rounded-lg border border-default">
            <li v-for="t in data.templates" :key="t.name" class="space-y-1 p-3">
              <p class="flex flex-wrap items-center gap-2"><span class="font-mono text-xs text-highlighted">{{ t.name }}</span><UBadge size="sm" variant="subtle" color="neutral" :label="t.to === 'guest' ? 'Guest' : t.to === 'team' ? 'Your team' : 'Partner'" /><UBadge v-if="t.status" size="sm" variant="subtle" :color="STATUS[t.status]?.color ?? 'neutral'" :label="STATUS[t.status]?.label ?? t.status" /></p>
              <p class="text-xs text-muted">{{ t.when }}</p>
              <p class="break-words text-default">{{ t.preview }}</p>
            </li>
          </ul>
          <UButton v-if="data.canSubmit && data.asked" class="mt-3" :label="toSend ? `Send ${toSend} to Meta for approval` : 'All sent to Meta'" :disabled="!toSend" @click="asking = true" />
        </template>
      </details>
    </template>
    <UModal :open="asking" title="Send these templates to Meta?" description="Meta reads the words and approves or refuses each. No guest or partner gets anything. Their buttons will open this site's address, so do this from the site they'll be used on." @update:open="v => asking = v">
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Not now" color="neutral" variant="ghost" @click="asking = false" />
          <UButton label="Send to Meta" :loading="busy" @click="send" />
        </div>
      </template>
    </UModal>
  </section>
</template>
