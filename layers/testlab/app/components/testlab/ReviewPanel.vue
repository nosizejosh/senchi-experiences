<script setup lang="ts">
/**
 * System → Test Lab → Review (#281, D64): every report waiting for review,
 * oldest first. Accept with verified minutes (capped at 1.5 times the
 * standard), or reject with a reason the tester sees. An accepted fail or
 * block can open a GitHub issue or be linked to an open one.
 */
interface Row {
  id: string, number: string, title: string, standard: number, section: string, cellLabel: string, planName: string, planUrl: string | null, roundName: string, testerName: string
  result: 'pass' | 'fail' | 'blocked', deviceModel: string, os: string | null, browser: string, network: string, downMbps: number, upMbps: number | null, latencyMs: number | null
  town: string, build: string, notes: string | null, steps: string | null, minutes: number, evidence: string[], recordingUrl: string | null, submittedAt: string
  reviewStatus: string, reviewReason: string | null, verifiedMinutes: number | null, issueNumber: number | null, newIssue: boolean, maxVerified: number
}

const route = useRoute()
const toast = useToast()
const errText = (e: unknown, fallback: string) => (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? fallback
const status = ref<'pending' | 'accepted' | 'rejected'>('pending')
const one = ref((route.query.report as string | undefined) ?? '')
const { data: rows, refresh, status: loadStatus } = await useFetch<Row[]>('/api/admin/lab/reports', {
  query: computed(() => one.value ? { report: one.value } : { status: status.value }),
  default: () => []
})
const repo = 'nosizejosh/senchi-experiences'
const NET: Record<string, string> = { 'wifi': 'Wi-Fi', '4g': '4G', '3g': '3G', 'patchy': 'patchy' }

const drafts = reactive<Record<string, { verified: number, reason: string, issue: 'none' | 'new' | 'duplicate', duplicateOf: number | undefined }>>({})
const draft = (r: Row) => (drafts[r.id] ??= { verified: r.maxVerified, reason: '', issue: r.result === 'pass' ? 'none' : 'new', duplicateOf: undefined })
const busy = ref('')
async function review(r: Row, decision: 'accept' | 'reject') {
  const d = draft(r)
  busy.value = r.id
  try {
    const body = decision === 'reject'
      ? { decision, reason: d.reason }
      : { decision, reason: d.reason || undefined, verifiedMinutes: Number(d.verified), issue: d.issue, duplicateOf: d.issue === 'duplicate' ? Number(d.duplicateOf) : undefined }
    const res = await $fetch<{ issueNumber: number | null }>(`/api/admin/lab/reports/${r.id}/review`, { method: 'POST', body })
    toast.add({ title: decision === 'reject' ? 'Rejected; the tester sees your reason' : res.issueNumber ? `Accepted; issue #${res.issueNumber}` : 'Accepted', color: 'success' })
    await refresh()
  }
  catch (e) {
    toast.add({ title: errText(e, 'Could not save the review'), color: 'error' })
  }
  finally {
    busy.value = ''
  }
}
const RESULT_COLOR = { pass: 'success', fail: 'error', blocked: 'warning' } as const
const ISSUES = [{ label: 'Open a new issue', value: 'new' }, { label: 'Repeat of an open issue', value: 'duplicate' }, { label: 'No issue', value: 'none' }]
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center gap-2">
      <template v-if="!one">
        <UButton v-for="s in (['pending', 'accepted', 'rejected'] as const)" :key="s" :label="s === 'pending' ? 'Waiting' : s === 'accepted' ? 'Accepted' : 'Rejected'" :variant="status === s ? 'solid' : 'outline'" size="sm" @click="status = s" />
      </template>
      <UButton v-else size="sm" variant="outline" icon="i-lucide-arrow-left" label="All waiting reports" @click="one = ''; status = 'pending'" />
      <span class="text-sm text-muted">{{ loadStatus === 'pending' ? 'Loading…' : `${rows.length} report${rows.length === 1 ? '' : 's'}` }}</span>
    </div>

    <p v-if="!rows.length && loadStatus !== 'pending'" class="text-sm text-muted">Nothing here.</p>

    <UCard v-for="r in rows" :key="r.id">
      <template #header>
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 class="font-semibold"><span class="font-mono">{{ r.number }}</span> {{ r.title }}</h3>
            <p class="text-sm text-muted">
              <a v-if="r.planUrl" :href="r.planUrl" target="_blank" rel="noopener" class="underline">{{ r.planName }}</a><span v-else>{{ r.planName }}</span>
              · Section {{ r.section }} · {{ r.roundName }} · {{ r.testerName }}
            </p>
          </div>
          <UBadge :label="r.result" :color="RESULT_COLOR[r.result]" variant="subtle" />
        </div>
      </template>

      <div class="grid gap-4 lg:grid-cols-2">
        <div class="space-y-2 text-sm">
          <p><span class="text-muted">Asked for</span> {{ r.cellLabel }}</p>
          <p><span class="text-muted">Tested on</span> {{ r.deviceModel }}<span v-if="r.os">, {{ r.os }}</span>, {{ r.browser }}, {{ NET[r.network] ?? r.network }} at {{ r.downMbps }} Mbps<span v-if="r.upMbps !== null"> / {{ r.upMbps }} up</span><span v-if="r.latencyMs !== null">, {{ r.latencyMs }} ms</span>, {{ r.town }}</p>
          <p><span class="text-muted">Build</span> {{ r.build }} · <span class="text-muted">sent</span> {{ new Date(r.submittedAt).toLocaleString('en-GB') }}</p>
          <p><span class="text-muted">Minutes</span> {{ r.minutes }} logged, {{ r.standard }} expected</p>
          <div v-if="r.steps"><p class="text-muted">Steps</p><p class="whitespace-pre-line">{{ r.steps }}</p></div>
          <div v-if="r.notes"><p class="text-muted">Notes</p><p class="whitespace-pre-line">{{ r.notes }}</p></div>
          <div v-if="r.evidence.length" class="flex flex-wrap gap-2">
            <a v-for="e in r.evidence" :key="e" :href="`/api/lab/evidence/${e}`" target="_blank" rel="noopener">
              <img :src="`/api/lab/evidence/${e}`" alt="Screenshot" class="h-28 w-auto rounded border border-default">
            </a>
          </div>
          <p v-if="r.recordingUrl?.startsWith('https://')"><a :href="r.recordingUrl" target="_blank" rel="noopener noreferrer" class="underline">Screen recording</a></p>
        </div>

        <div v-if="r.reviewStatus === 'pending'" class="space-y-3 rounded-md border border-default p-3">
          <UFormField label="Verified minutes" :hint="`at most ${r.maxVerified}`"><UInput v-model="draft(r).verified" type="number" min="0" :max="r.maxVerified" class="w-28" /></UFormField>
          <UFormField v-if="r.result !== 'pass'" label="GitHub">
            <URadioGroup v-model="draft(r).issue" :items="ISSUES" />
          </UFormField>
          <UFormField v-if="draft(r).issue === 'duplicate'" label="Open issue number"><UInput v-model="draft(r).duplicateOf" type="number" min="1" placeholder="292" class="w-28" /></UFormField>
          <UFormField label="Reason or note" hint="Needed to reject; the tester sees it"><UTextarea v-model="draft(r).reason" :rows="2" class="w-full" /></UFormField>
          <div class="flex flex-wrap gap-2">
            <UButton label="Accept" icon="i-lucide-check" :loading="busy === r.id" @click="review(r, 'accept')" />
            <UButton label="Reject" icon="i-lucide-x" color="error" variant="outline" :disabled="draft(r).reason.trim().length < 5" :loading="busy === r.id" @click="review(r, 'reject')" />
          </div>
        </div>
        <div v-else class="space-y-1 text-sm">
          <p><UBadge :label="r.reviewStatus" :color="r.reviewStatus === 'accepted' ? 'success' : 'error'" variant="subtle" /> {{ r.verifiedMinutes ?? 0 }} verified minutes</p>
          <p v-if="r.reviewReason" class="text-muted">“{{ r.reviewReason }}”</p>
          <p v-if="r.issueNumber"><a :href="`https://github.com/${repo}/issues/${r.issueNumber}`" target="_blank" rel="noopener" class="underline">Issue #{{ r.issueNumber }}</a>{{ r.newIssue ? ' (opened by this report)' : ' (repeat)' }}</p>
        </div>
      </div>
    </UCard>
  </div>
</template>
