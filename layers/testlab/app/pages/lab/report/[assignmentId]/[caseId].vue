<script setup lang="ts">
/**
 * /lab/report/:assignment/:case — report one test from the phone (#280, D64).
 * The device list comes from the tester's own devices that fit the
 * assignment's phone, browser and network; town and speed are remembered
 * on the phone; build comes from /api/health. Screenshots are shrunk on the
 * phone before upload (D65). An unfinished report is kept on the phone if
 * the network drops. Accepted reports can't change.
 */
import { labCell, NETWORK_LABELS, type LabNetwork } from '../../../../../shared/utils/labMatrix'

interface Device { kind: string, model: string, os?: string, browsers?: string[] }
interface Me { status: string, twoFactor: boolean, devices: Device[] }
interface Round { id: string, name: string, dueOn: string, assignments: Array<{ id: string, plan: { name: string, docUrl: string | null }, section: string, inFiles: boolean, sectionName: string | null, sectionHtml: string, setupHtml: string, cell: string, cellLabel: string, cases: Array<{ id: string, number: string, title: string, minutes: number, stepsHtml: string, expectedHtml: string, report: { id: string, status: string, reason: string | null } | null }> }> }
interface Report { result: string, deviceKind: string, deviceModel: string, os: string | null, browser: string, network: string, downMbps: number, upMbps: number | null, latencyMs: number | null, town: string, build: string, notes: string | null, steps: string | null, minutes: number, evidence: string[], recordingUrl: string | null, reviewStatus: string, reviewReason: string | null }

const route = useRoute()
const assignmentId = route.params.assignmentId as string
const caseId = route.params.caseId as string
useHead({ title: 'Report a test' })
const toast = useToast()
const errText = (e: unknown, fallback: string) => (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? fallback

const { data: me } = await useFetch<Me>('/api/lab/me')
const { data: rounds } = await useFetch<Round[]>('/api/lab/rounds', { default: () => [] })
const found = computed(() => {
  for (const r of rounds.value) {
    const a = r.assignments.find(x => x.id === assignmentId)
    const c = a?.cases.find(x => x.id === caseId)
    if (a && c) return { round: r, a, c }
  }
  return null
})
if (!found.value) throw createError({ statusCode: 404, statusMessage: 'That test isn\'t in your open rounds', fatal: true })
const cell = computed(() => labCell(found.value!.a.cell)!)
const existingId = found.value.c.report?.id
const { data: existing } = existingId ? await useFetch<Report>(`/api/lab/reports/${existingId}`) : { data: ref<Report | null>(null) }
const locked = computed(() => existing.value?.reviewStatus === 'accepted')

const fitting = computed(() => (me.value?.devices ?? []).filter(d => cell.value.kinds.includes(d.kind) && (d.browsers ?? []).some(b => cell.value.browsers.includes(b))))
const BROWSER_LABELS: Record<string, string> = { 'safari': 'Safari', 'chrome': 'Chrome', 'opera': 'Opera', 'samsung-internet': 'Samsung Internet', 'edge': 'Edge', 'firefox': 'Firefox' }

const draftKey = `lab-draft:${assignmentId}:${caseId}`
const form = reactive({
  device: 0, browser: '', network: cell.value.networks[0] as string, downMbps: '' as string | number, upMbps: '' as string | number, latencyMs: '' as string | number,
  town: '', build: '', result: '' as '' | 'pass' | 'fail' | 'blocked', notes: '', steps: '', minutes: found.value.c.minutes as number, evidence: [] as string[], recordingUrl: ''
})
const deviceItems = computed(() => fitting.value.map((d, i) => ({ label: `${d.model}${d.os ? ` (${d.os})` : ''}`, value: i })))
const browserItems = computed(() => (fitting.value[form.device]?.browsers ?? []).filter(b => cell.value.browsers.includes(b)).map(b => ({ label: BROWSER_LABELS[b] ?? b, value: b })))
const networkItems = computed(() => cell.value.networks.map(n => ({ label: NETWORK_LABELS[n as LabNetwork], value: n })))
watch(browserItems, (items) => { if (!items.some(i => i.value === form.browser)) form.browser = items[0]?.value ?? '' }, { immediate: true })

onMounted(async () => {
  const saved = (() => { try { return JSON.parse(localStorage.getItem(draftKey) ?? 'null') } catch { return null } })()
  const remembered = (() => { try { return JSON.parse(localStorage.getItem('lab-last') ?? '{}') } catch { return {} } })()
  if (existing.value && !saved) {
    const e = existing.value
    const i = fitting.value.findIndex(d => d.kind === e.deviceKind && d.model === e.deviceModel)
    Object.assign(form, { device: Math.max(i, 0), browser: e.browser, network: e.network, downMbps: e.downMbps, upMbps: e.upMbps ?? '', latencyMs: e.latencyMs ?? '', town: e.town, build: e.build, result: e.result, notes: e.notes ?? '', steps: e.steps ?? '', minutes: e.minutes, evidence: [...e.evidence], recordingUrl: e.recordingUrl ?? '' })
  }
  else if (saved) Object.assign(form, saved)
  else Object.assign(form, { town: remembered.town ?? '', downMbps: remembered.downMbps ?? '' })
  if (!form.build) {
    const h = await $fetch<{ version?: string, commit?: string }>('/api/health').catch(() => null)
    if (h?.version) form.build = `${h.version} ${h.commit ?? ''}`.trim()
  }
})
watch(form, (f) => { if (!locked.value) { try { localStorage.setItem(draftKey, JSON.stringify(f)) } catch { /* private mode */ } } }, { deep: true })

/* Screenshots: shrunk on the phone to at most 1280 px, JPEG, before upload (D65) */
const uploading = ref(false)
async function shrink(file: File): Promise<Blob> {
  const img = await createImageBitmap(file)
  const scale = Math.min(1, 1280 / Math.max(img.width, img.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.width * scale)
  canvas.height = Math.round(img.height * scale)
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
  for (const q of [0.8, 0.65, 0.5]) {
    const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', q))
    if (blob && blob.size <= 700 * 1024) return blob
  }
  throw new Error('That screenshot is too large even when shrunk')
}
async function addShots(e: Event) {
  const files = [...((e.target as HTMLInputElement).files ?? [])].slice(0, 5 - form.evidence.length)
  uploading.value = true
  try {
    for (const f of files) {
      const fd = new FormData()
      fd.append('file', await shrink(f), 'screenshot.jpg')
      const { id } = await $fetch<{ id: string }>('/api/lab/evidence', { method: 'POST', body: fd })
      form.evidence.push(id)
    }
  }
  catch (err) {
    toast.add({ title: err instanceof Error && !('data' in err) ? err.message : errText(err, 'Could not add the screenshot'), color: 'error' })
  }
  finally {
    uploading.value = false
    ;(e.target as HTMLInputElement).value = ''
  }
}

const num = (v: string | number) => v === '' || v === null ? null : Number(v)
const sending = ref(false)
async function send() {
  const d = fitting.value[form.device]
  if (!d) return
  sending.value = true
  try {
    await $fetch('/api/lab/reports', {
      method: 'POST',
      body: {
        assignmentId, caseId, result: form.result, deviceKind: d.kind, deviceModel: d.model, os: d.os || null, browser: form.browser, network: form.network,
        downMbps: num(form.downMbps), upMbps: num(form.upMbps), latencyMs: num(form.latencyMs), town: form.town, build: form.build,
        notes: form.notes || null, steps: form.steps || null, minutes: Number(form.minutes), evidence: form.evidence, recordingUrl: form.recordingUrl.trim() || null
      }
    })
    try {
      localStorage.removeItem(draftKey)
      localStorage.setItem('lab-last', JSON.stringify({ town: form.town, downMbps: form.downMbps }))
    } catch { /* private mode */ }
    toast.add({ title: 'Report sent', color: 'success' })
    await navigateTo('/lab')
  }
  catch (e) {
    toast.add({ title: errText(e, 'Could not send the report. It\'s kept on this phone; try again.'), color: 'error' })
  }
  finally {
    sending.value = false
  }
}
const canSend = computed(() => !!form.result && fitting.value.length > 0 && !!form.browser && form.downMbps !== '' && form.town.trim().length >= 2 && !!form.build
  && Number(form.minutes) >= 1 && (form.result === 'pass' || form.steps.trim().length >= 10) && !uploading.value)
</script>

<template>
  <div v-if="found" class="mx-auto max-w-xl p-4 sm:p-6 space-y-5">
    <div class="flex items-center justify-between">
      <UButton to="/lab" variant="ghost" icon="i-lucide-arrow-left" label="My rounds" class="-ml-2" />
      <!-- How to report, with evidence (#332) -->
      <UButton to="/lab/help?for=/lab/report/[assignmentId]/[caseId]" icon="i-lucide-circle-help" color="neutral" variant="ghost" aria-label="Help for this page" title="Help for this page" />
    </div>
    <div>
      <p class="text-sm text-muted">{{ found.round.name }} · Section {{ found.a.section }}</p>
      <h1 class="text-xl font-semibold text-highlighted"><span class="font-mono">{{ found.c.number }}</span> {{ found.c.title }}</h1>
      <p class="text-sm text-muted">On {{ found.a.cellLabel }}. {{ found.a.plan.name }}, test {{ found.c.number }}.</p>
    </div>

    <!-- The test from the master test plan in the deployed files (#484, D156) -->
    <UCard>
      <div class="space-y-4 text-sm">
        <details v-if="found.a.setupHtml" class="rounded-md border border-default p-3">
          <summary class="cursor-pointer font-medium">Test data to set up first (section 0)</summary>
          <TestlabPlanText :html="found.a.setupHtml" class="mt-2" />
        </details>
        <details v-if="found.a.sectionHtml" class="rounded-md border border-default p-3">
          <summary class="cursor-pointer font-medium">About section {{ found.a.section }}<span v-if="found.a.sectionName">: {{ found.a.sectionName }}</span></summary>
          <TestlabPlanText :html="found.a.sectionHtml" class="mt-2" />
        </details>
        <section>
          <h2 class="mb-1 font-semibold text-highlighted">Steps</h2>
          <TestlabPlanText v-if="found.c.stepsHtml" :html="found.c.stepsHtml" />
          <p v-else-if="found.a.inFiles" class="text-muted">This test is no longer in the plan; ask in your round before running it.</p>
          <p v-else class="text-muted">
            This plan's steps aren't in the app yet: read test {{ found.c.number }} in
            <a v-if="found.a.plan.docUrl" :href="found.a.plan.docUrl" target="_blank" rel="noopener" class="underline">{{ found.a.plan.name }}</a><span v-else>{{ found.a.plan.name }}</span>.
          </p>
        </section>
        <section v-if="found.c.expectedHtml">
          <h2 class="mb-1 font-semibold text-highlighted">Expected</h2>
          <TestlabPlanText :html="found.c.expectedHtml" />
        </section>
      </div>
    </UCard>

    <UAlert v-if="locked" color="success" variant="soft" icon="i-lucide-check" title="Accepted" description="This report has been accepted, so it can't change." />
    <UAlert v-else-if="existing?.reviewStatus === 'rejected'" color="error" variant="soft" icon="i-lucide-rotate-ccw" title="Rejected: redo it" :description="existing.reviewReason ?? ''" />
    <UAlert
      v-if="!fitting.length" color="warning" variant="soft" icon="i-lucide-smartphone"
      :title="`You need ${cell.label.split(' · ').slice(0, 2).join(' with ')} for this test`" description="Add the phone and browser under My details, then come back."
    />

    <fieldset :disabled="locked" class="space-y-5">
      <UCard>
        <template #header><h2 class="font-semibold">What happened</h2></template>
        <div class="space-y-3">
          <URadioGroup v-model="form.result" orientation="horizontal" :items="[{ label: 'Pass', value: 'pass' }, { label: 'Fail', value: 'fail' }, { label: 'Blocked', value: 'blocked' }]" />
          <UFormField v-if="form.result && form.result !== 'pass'" label="What you did and what went wrong" hint="Steps someone else can follow" required>
            <UTextarea v-model="form.steps" :rows="5" class="w-full" placeholder="1. Opened … 2. Tapped … 3. Expected … but saw …" />
          </UFormField>
          <UFormField label="Notes (optional)"><UTextarea v-model="form.notes" :rows="2" class="w-full" /></UFormField>
          <UFormField label="Minutes spent" :hint="`about ${found.c.minutes} expected`"><UInput v-model="form.minutes" type="number" min="1" max="480" class="w-28" /></UFormField>
        </div>
      </UCard>

      <UCard>
        <template #header><h2 class="font-semibold">Where you tested</h2></template>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Phone or laptop"><USelect v-model="form.device" :items="deviceItems" class="w-full" /></UFormField>
          <UFormField label="Browser"><USelect v-model="form.browser" :items="browserItems" class="w-full" /></UFormField>
          <UFormField label="Network"><USelect v-model="form.network" :items="networkItems" class="w-full" /></UFormField>
          <UFormField label="Town"><UInput v-model="form.town" placeholder="Kasoa" class="w-full" autocomplete="address-level2" /></UFormField>
          <UFormField label="Download speed (Mbps)" hint="from fast.com or a speed test"><UInput v-model="form.downMbps" type="number" step="0.1" min="0" inputmode="decimal" class="w-full" /></UFormField>
          <UFormField label="Upload (Mbps, optional)"><UInput v-model="form.upMbps" type="number" step="0.1" min="0" inputmode="decimal" class="w-full" /></UFormField>
          <UFormField label="Latency (ms, optional)"><UInput v-model="form.latencyMs" type="number" min="0" inputmode="numeric" class="w-full" /></UFormField>
          <UFormField label="Build" hint="filled in for you"><UInput v-model="form.build" class="w-full" /></UFormField>
        </div>
      </UCard>

      <UCard>
        <template #header><h2 class="font-semibold">Screenshots</h2><p class="text-sm text-muted">Test data only. Up to 5; or a link to a screen recording.</p></template>
        <div class="space-y-3">
          <div v-if="form.evidence.length" class="flex flex-wrap gap-2">
            <div v-for="(id, i) in form.evidence" :key="id" class="relative">
              <img :src="`/api/lab/evidence/${id}`" alt="Screenshot" class="h-24 w-auto rounded border border-default">
              <UButton v-if="!locked" size="xs" color="neutral" icon="i-lucide-x" aria-label="Remove screenshot" class="absolute -right-2 -top-2" @click="form.evidence.splice(i, 1)" />
            </div>
          </div>
          <label v-if="!locked && form.evidence.length < 5" class="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-primary">
            <UIcon name="i-lucide-image-plus" /> {{ uploading ? 'Adding…' : 'Add screenshots' }}
            <input type="file" accept="image/*" multiple class="sr-only" :disabled="uploading" @change="addShots">
          </label>
          <UFormField label="Recording link (optional)"><UInput v-model="form.recordingUrl" placeholder="https://" class="w-full" /></UFormField>
        </div>
      </UCard>

      <UButton v-if="!locked" :label="existing ? 'Send again' : 'Send report'" icon="i-lucide-send" size="lg" block :loading="sending" :disabled="!canSend" @click="send" />
    </fieldset>
  </div>
</template>
