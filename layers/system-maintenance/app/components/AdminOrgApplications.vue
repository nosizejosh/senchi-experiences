<script setup lang="ts">
/**
 * System → Organisations: businesses that signed themselves up (#68, D291).
 * Read each application and approve it with every check ticked, send it back
 * with a note, or decline it. docs/manual/02-organisations.md
 */
import { APPLICATION_WORDS, APPROVAL_CHECKS, BUSINESS_WORDS, LICENCE_WORDS, type ApplicationFields, type ApplicationStatus } from '../../../shared/shared/utils/orgApplication'

interface Row extends ApplicationFields { id: string, name: string, slug: string, status: ApplicationStatus, signedUpAt: string, submittedAt: string | null, decisionNote: string | null, licenceFile: string | null }

const emit = defineEmits<{ decided: [] }>()
const toast = useToast()
const { data, error, refresh } = await useFetch<{ applications: Row[] }>('/api/admin/organizations/applications', { default: () => ({ applications: [] }) })
const waiting = computed(() => data.value.applications.filter(a => a.status === 'submitted'))
const others = computed(() => data.value.applications.filter(a => a.status !== 'submitted'))
const showOthers = ref(false)
const day = (iso: string | null) => iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : ''

type Action = 'approve' | 'changes' | 'decline'
const deciding = ref<{ row: Row, action: Action } | null>(null)
const note = ref('')
const checks = reactive<Record<string, boolean>>({})
const busy = ref(false)
const problem = ref('')
const reopening = computed(() => deciding.value?.row.status === 'declined')
const TITLE: Record<Action, string> = { approve: 'Make them a host?', changes: 'Send it back?', decline: 'Decline it?' }
const BUTTON: Record<Action, string> = { approve: 'Approve', changes: 'Send it back', decline: 'Decline' }
function start(row: Row, action: Action) {
  note.value = ''
  problem.value = ''
  for (const c of APPROVAL_CHECKS) checks[c.key] = false
  deciding.value = { row, action }
}
const ready = computed(() => deciding.value?.action === 'approve' ? APPROVAL_CHECKS.every(c => checks[c.key]) : note.value.trim().length >= 10)
async function decide() {
  const d = deciding.value!
  busy.value = true
  problem.value = ''
  try {
    await $fetch(`/api/admin/organizations/${d.row.id}/application`, { method: 'POST', body: d.action === 'approve' ? { action: 'approve', readAt: d.row.submittedAt, checks: { ...checks }, ...(note.value.trim() ? { note: note.value.trim() } : {}) } : { action: d.action, readAt: d.row.submittedAt, note: note.value.trim() } })
    toast.add({ title: d.action === 'approve' ? `${d.row.name} is now a host` : d.action === 'changes' ? `Sent back to ${d.row.name}` : `${d.row.name} declined`, description: 'Their owners and admins are emailed.', color: 'success' })
    deciding.value = null
    await refresh()
    emit('decided')
  }
  catch (caught) {
    const e = asApiError(caught)
    problem.value = e?.data?.message ?? e?.data?.statusMessage ?? e?.message ?? 'Could not save. Try again.'
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <UCard v-if="data.applications.length || error">
    <template #header>
      <h3 class="font-semibold">
        Applications
      </h3>
      <p class="text-sm text-muted">
        Businesses that signed themselves up. None can sell until you approve it.
      </p>
    </template>
    <p v-if="error" class="text-sm text-error">
      Could not load the applications. Reload the page to try again.
    </p>
    <p v-else-if="!waiting.length" class="text-sm text-muted">
      Nothing is waiting for you.
    </p>
    <ul v-else class="divide-y divide-default" aria-label="Applications to decide">
      <li v-for="a in waiting" :key="a.id" class="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
        <div>
          <p class="font-medium text-highlighted">
            {{ a.name }} <span class="font-mono text-xs text-muted">/{{ a.slug }}</span>
          </p>
          <p class="text-xs text-muted">
            Sent {{ day(a.submittedAt) }}
          </p>
        </div>
        <p class="max-w-prose whitespace-pre-line text-sm">
          {{ a.about }}
        </p>
        <dl class="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
          <dt class="text-muted">Where</dt><dd>{{ a.area }}</dd>
          <dt class="text-muted">Business</dt><dd>{{ a.businessType ? BUSINESS_WORDS[a.businessType] : '' }}<template v-if="a.registrationNumber">, {{ a.registrationNumber }}</template></dd>
          <dt class="text-muted">Tourism licence</dt>
          <dd>{{ a.licence ? LICENCE_WORDS[a.licence] : '' }}<template v-if="a.licenceFileId">: <a :href="`/api/org/files/${a.licenceFileId}?slug=${a.slug}`" target="_blank" rel="noopener" class="font-medium text-primary underline">{{ a.licenceFile }}</a></template></dd>
          <dt class="text-muted">Talk to</dt><dd>{{ a.contactName }}, <a :href="`tel:${a.contactPhone}`" class="text-primary underline">{{ a.contactPhone }}</a></dd>
        </dl>
        <div class="flex flex-wrap gap-2">
          <UButton label="Approve" size="sm" @click="start(a, 'approve')" />
          <UButton label="Send back" size="sm" color="neutral" variant="outline" @click="start(a, 'changes')" />
          <UButton label="Decline" size="sm" color="neutral" variant="ghost" @click="start(a, 'decline')" />
        </div>
      </li>
    </ul>
    <div v-if="others.length" class="mt-4 border-t border-default pt-3">
      <UButton :label="showOthers ? 'Hide the rest' : `Show ${others.length} not waiting for you`" size="sm" color="neutral" variant="ghost" @click="showOthers = !showOthers" />
      <ul v-if="showOthers" class="mt-2 divide-y divide-default text-sm">
        <li v-for="a in others" :key="a.id" class="flex flex-wrap items-center justify-between gap-2 py-2">
          <span>{{ a.name }} <span class="text-xs text-muted">signed up {{ day(a.signedUpAt) }}</span></span>
          <span class="flex items-center gap-2">
            <UBadge :color="APPLICATION_WORDS[a.status].color" variant="subtle" :label="APPLICATION_WORDS[a.status].label" />
            <UButton v-if="a.status === 'declined'" label="Open it again" size="xs" color="neutral" variant="outline" @click="start(a, 'changes')" />
          </span>
        </li>
      </ul>
    </div>

    <UModal :open="!!deciding" :title="deciding ? reopening ? 'Open it again?' : TITLE[deciding.action] : ''" :description="deciding?.row.name" @update:open="v => { if (!v) deciding = null }">
      <template #body>
        <div class="flex flex-col gap-4">
          <template v-if="deciding?.action === 'approve'">
            <p class="text-sm">
              They can publish what they sell straight away. 82Brands takes their guests' money, and the payout list doesn't pay a host for its own stays and experiences yet: agree how you'll pay them before you approve.
            </p>
            <UCheckbox v-for="c in APPROVAL_CHECKS" :key="c.key" v-model="checks[c.key]" :name="`check-${c.key}`" :label="c.label" />
          </template>
          <UFormField :label="deciding?.action === 'approve' ? 'A note to them (optional)' : deciding?.action === 'changes' ? 'What do you need from them?' : 'Why?'" name="decision-note" help="They read this in the back office and by email.">
            <UTextarea v-model="note" :rows="3" maxlength="1000" class="w-full" />
          </UFormField>
          <p v-if="problem" class="text-sm text-error" role="alert">
            {{ problem }}
          </p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Not yet" color="neutral" variant="ghost" @click="deciding = null" />
          <UButton :label="deciding ? reopening ? 'Open it again' : BUTTON[deciding.action] : ''" :color="deciding?.action === 'decline' ? 'error' : 'primary'" :disabled="!ready" :loading="busy" @click="decide" />
        </div>
      </template>
    </UModal>
  </UCard>
</template>
