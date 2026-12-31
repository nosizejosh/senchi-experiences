<script setup lang="ts">
/**
 * System → Atlas leads (#1111, D499, D500): what the atlas might want, from
 * pages you paste and from what guests look for and don't find, for a yes or a
 * no; the pages; and each month's report. A yes is an entry that is only heard
 * of. Sys-admins only. docs/manual/77-atlas.md
 */
import { LEAD_NOS, LEAD_PAGE, LEAD_PAGE_KINDS, LEAD_SIDES, proposedInAll, quotedBy, type LeadNo, type LeadPageKind } from '../../../../../../shared/utils/atlasDiscovery'
import { ATLAS_TEXT } from '../../../../../../shared/utils/atlas'
import type { AtlasLeadsOffice } from '../../../../../../server/utils/atlasDiscovery'

const { data, error, refresh } = await useFetch<AtlasLeadsOffice>('/api/admin/atlas-leads', { key: 'admin-atlas-leads' })
const route = useRoute()
const system = computed(() => `/admin/${route.params.tenant_slug}/system`)
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const monthName = (m: string) => new Date(`${m}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const kindName = (key: string | null) => data.value?.kinds.find(k => k.key === key)?.name ?? 'Kind not known'
const n = (x: number, one: string, many = `${one}s`) => `${x.toLocaleString('en-GB')} ${x === 1 ? one : many}`

const busy = ref(false)
const said = ref('')
const problem = ref('')
async function run(work: () => Promise<string>) {
  if (busy.value) return
  busy.value = true
  said.value = problem.value = ''
  try {
    said.value = await work()
    await refresh()
  }
  catch (e) { problem.value = asApiError(e)?.data?.statusMessage ?? 'That didn\'t work. Try again in a moment.' }
  busy.value = false
}
const look = () => run(async () => {
  await $fetch('/api/admin/atlas-leads/look', { method: 'POST' })
  return 'It is looking. Reload the page in a minute or two.'
})

/* Yes or no */
type Lead = AtlasLeadsOffice['waiting'][number]
const NOWHERE = 'none'
const yes = ref<{ id: string, name: string, category: string, areaId: string } | null>(null)
const no = ref<Lead | null>(null)
const yesOpen = computed({ get: () => !!yes.value, set: (v) => { if (!v) yes.value = null } })
const noOpen = computed({ get: () => !!no.value, set: (v) => { if (!v) no.value = null } })
function askYes(l: Lead) {
  problem.value = ''
  const area = data.value?.areas.find(a => l.place && a.name.toLowerCase().includes(l.place.toLowerCase()))
  yes.value = { id: l.id, name: l.name, category: l.category ?? '', areaId: area?.id ?? NOWHERE }
}
const accept = () => run(async () => {
  const { id, name, category, areaId } = yes.value!
  await $fetch(`/api/admin/atlas-leads/${id}/accept`, { method: 'POST', body: { name, category, areaId: areaId === NOWHERE ? null : areaId } })
  yes.value = null
  return `${name} is in the atlas, only heard of until a scout finds it.`
})
const decline = (why: LeadNo) => run(async () => {
  const l = no.value!
  await $fetch(`/api/admin/atlas-leads/${l.id}/decline`, { method: 'POST', body: { no: why } })
  no.value = null
  return `${l.name} won't be proposed again.`
})
const putBack = (d: AtlasLeadsOffice['decided'][number]) => run(async () => {
  await $fetch(`/api/admin/atlas-leads/${d.id}/back`, { method: 'POST' })
  return `${d.name} waits again.`
})

/* Pages */
type Page = AtlasLeadsOffice['pages'][number]
const AGAIN = [{ value: '0', label: 'No, once is enough' }, { value: '30', label: 'Every month' }, { value: '90', label: 'Every three months' }, { value: '365', label: 'Every year' }]
const pasting = ref(false)
const form = reactive({ id: undefined as string | undefined, kind: 'register' as LeadPageKind, title: '', url: '', words: '', again: '0' })
function paste(p?: Page) {
  problem.value = ''
  Object.assign(form, { id: p?.id, kind: p?.kind ?? 'register', title: p?.title ?? '', url: p?.url ?? '', words: '', again: String(p?.againDays ?? 0) })
  pasting.value = true
}
const send = () => run(async () => {
  const { again, ...page } = form
  await $fetch('/api/admin/atlas-leads/pages', { method: 'POST', body: { ...page, againDays: Number(again) || null } })
  pasting.value = false
  return `${form.title} waits for the Supply desk.`
})
const drop = (p: Page) => run(async () => {
  await $fetch(`/api/admin/atlas-leads/pages/${p.id}`, { method: 'DELETE' })
  return `${p.title} is off the list. What it gave stays.`
})
const stands = (p: Page) => p.stuck
  ? 'The desk couldn\'t make sense of it. Paste a shorter part.'
  : p.waits
    ? `Waits to be read, since ${day(p.pastedAt)}`
    : !p.readAt
      ? 'Nobody read it in time, so its words were deleted. Paste it again.'
      : `Read ${day(p.readAt)}: ${n(p.found ?? 0, 'lead')}${p.known ? `, ${p.known} we had or were asked about` : ''}${p.dropped ? `, ${p.dropped} left out as not on the page` : ''}`
</script>

<template>
  <div class="space-y-6 p-4 pb-16">
    <div class="flex flex-wrap items-start justify-between gap-4">
      <div class="space-y-1">
        <div class="flex flex-wrap items-center gap-2">
          <h1 class="text-xl font-semibold text-highlighted">Atlas leads</h1>
          <UBadge v-if="data" :color="data.on ? 'success' : 'neutral'" variant="subtle" :label="data.on ? 'On' : 'Off'" />
          <UBadge v-if="data?.waitingInAll" color="warning" variant="subtle" :label="`${n(data.waitingInAll, 'lead')} to answer`" />
        </div>
        <p class="max-w-3xl text-sm text-muted">Things the atlas might want, from pages you paste and from what guests look for and don't find. A yes puts one in the atlas as only heard of. A scout still has to find it.</p>
      </div>
      <div v-if="data" class="flex flex-wrap gap-2">
        <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="Look now" :disabled="!data.on" :loading="busy" @click="look" />
        <UButton icon="i-lucide-clipboard-paste" label="Paste a page" @click="paste()" />
      </div>
    </div>

    <UAlert v-if="error" color="error" variant="subtle" title="This didn't load" :description="error.statusMessage || 'Try again in a moment.'" />
    <template v-else-if="data">
      <p aria-live="polite" class="text-sm text-success empty:hidden">{{ said }}</p>
      <p v-if="problem && !yes && !no && !pasting" role="alert" class="text-sm text-error">{{ problem }}</p>
      <p v-if="data.on && !data.desk.on" class="rounded-lg border border-default p-4 text-sm">The Supply desk isn't reading pages now. {{ data.desk.why }} See <NuxtLink :to="`${system}/ai-desks`" class="text-primary underline">System → AI desks</NuxtLink>. What guests look for is still counted.</p>

      <UCard>
        <template #header><h2 class="font-semibold text-highlighted">To answer</h2></template>
        <p v-if="!data.waiting.length" class="text-sm text-muted">Nothing waits. Paste a register, a list of places or a festival calendar, and the Supply desk reads it tonight.</p>
        <ul v-else class="divide-y divide-default">
          <li v-for="l in data.waiting" :key="l.id" class="space-y-2 py-4 first:pt-0 last:pb-0">
            <h3 class="break-words font-medium text-highlighted">{{ l.name }}</h3>
            <p class="text-sm text-muted">{{ [LEAD_SIDES[l.side], kindName(l.category), l.place, l.season].filter(Boolean).join(' · ') }}</p>
            <p class="max-w-3xl break-words text-sm">{{ l.why }}</p>
            <p v-if="l.quote" class="max-w-3xl break-words text-sm text-muted">{{ quotedBy(l.side) }}: “{{ l.quote }}”</p>
            <p v-if="l.like" class="max-w-3xl break-words text-sm">The atlas has {{ l.like }}. Is it the same one?</p>
            <p v-if="l.sourceUrl" class="text-sm"><a :href="l.sourceUrl" target="_blank" rel="noopener noreferrer nofollow" class="break-all text-primary underline">{{ l.sourceUrl }}</a></p>
            <div class="flex flex-wrap gap-2">
              <UButton size="sm" label="Add to the atlas" :aria-label="`Add to the atlas: ${l.name}`" @click="askYes(l)" />
              <UButton size="sm" color="neutral" variant="outline" label="No" :aria-label="`No, not ${l.name}`" @click="no = l; problem = ''" />
            </div>
          </li>
        </ul>
        <p v-if="data.waitingInAll > data.waiting.length" class="mt-3 text-sm text-muted">The first {{ data.waiting.length }} of {{ data.waitingInAll }}. More show as you answer these.</p>
        <details v-if="data.decided.length" class="mt-4 text-sm">
          <summary class="cursor-pointer text-muted">Answered lately ({{ data.decided.length }})</summary>
          <ul class="mt-2 divide-y divide-default">
            <li v-for="d in data.decided" :key="d.id" class="flex flex-wrap items-center justify-between gap-2 py-2">
              <span class="min-w-0 break-words"><NuxtLink v-if="d.entryId" :to="`${system}/atlas/${d.entryId}`" class="text-primary underline">{{ d.name }}</NuxtLink><template v-else>{{ d.name }}</template> <span class="text-muted">· {{ d.status === 'accepted' ? 'added' : d.no ? LEAD_NOS[d.no].toLowerCase() : 'no' }}, {{ d.by ?? 'someone who left' }}, {{ day(d.decidedAt) }}</span></span>
              <UButton v-if="d.status === 'declined'" size="xs" color="neutral" variant="ghost" label="Put back" :aria-label="`Put back: ${d.name}`" :disabled="busy" @click="putBack(d)" />
            </li>
          </ul>
        </details>
      </UCard>

      <UCard>
        <template #header><h2 class="font-semibold text-highlighted">Pages</h2><p class="text-sm text-muted">Only pages anyone can open without signing in, where the site allows it. The app never opens the address itself.</p></template>
        <p v-if="!data.pages.length" class="text-sm text-muted">None yet.</p>
        <ul v-else class="divide-y divide-default">
          <li v-for="p in data.pages" :key="p.id" class="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
            <div class="min-w-0 space-y-1 text-sm">
              <p class="flex flex-wrap items-center gap-2"><a :href="p.url" target="_blank" rel="noopener noreferrer nofollow" class="break-words font-medium text-primary underline">{{ p.title }}</a><UBadge v-if="p.due" color="warning" variant="subtle" size="sm" label="Paste it again" /></p>
              <p class="text-muted">{{ LEAD_PAGE_KINDS[p.kind] }} · {{ stands(p) }}</p>
            </div>
            <span class="flex flex-wrap gap-2">
              <UButton size="sm" color="neutral" variant="outline" label="Paste again" :aria-label="`Paste again: ${p.title}`" @click="paste(p)" />
              <UButton size="sm" color="neutral" variant="ghost" label="Take off" :aria-label="`Take off: ${p.title}`" :disabled="busy" @click="drop(p)" />
            </span>
          </li>
        </ul>
      </UCard>

      <UCard>
        <template #header><h2 class="font-semibold text-highlighted">Month by month</h2><p class="text-sm text-muted">What was proposed, what you added, and what guests wanted that we don't have.</p></template>
        <div class="divide-y divide-default">
          <section v-for="r in data.reports" :key="r.month" class="space-y-2 py-4 text-sm first:pt-0 last:pb-0">
            <h3 class="font-medium text-highlighted">{{ monthName(r.month) }}{{ r.now ? ', so far' : '' }}</h3>
            <p>{{ n(proposedInAll(r.report), 'lead') }} proposed ({{ r.report.proposed.page }} from pages, {{ r.report.proposed.guests }} from guests, {{ r.report.proposed.desk }} from desks outside), {{ r.report.accepted }} added, {{ r.report.declined }} turned down.</p>
            <template v-if="r.report.unmet.length">
              <p>Wanted, and not on sale:</p>
              <ul class="list-disc space-y-1 ps-5"><li v-for="u in r.report.unmet" :key="u.topic"><b class="font-medium">{{ u.topic }}</b>: {{ [u.asks ? `${n(u.asks, 'guest')} looked for it` : '', u.wishes ? `${n(u.wishes, 'guest')} wished for it` : ''].filter(Boolean).join(', ') }}</li></ul>
            </template>
            <p v-else class="text-muted">Nothing {{ r.report.askedBy }} or more guests wanted went unmet.</p>
            <p v-if="r.report.fewer" class="text-muted">{{ n(r.report.fewer, 'other thing was', 'other things were') }} wanted by fewer than {{ r.report.askedBy }} guests. What they are isn't shown.</p>
            <p v-if="r.report.other" class="text-muted">{{ n(r.report.other, 'guest') }} looked for something that isn't on our list.</p>
            <p v-if="r.report.interest.length">Waiting to be told: {{ r.report.interest.map(i => `${i.occasion} (${i.people})`).join(', ') }}.</p>
          </section>
        </div>
      </UCard>

      <AdminRuleSettings group="atlas-leads" @saved="refresh" />
    </template>

    <UModal v-model:open="yesOpen" title="Add it to the atlas" description="Put the name right first, if it needs it. It is only heard of until it has a pin and somebody to ask.">
      <template #body>
        <form v-if="yes" class="space-y-4" @submit.prevent="accept">
          <UFormField label="Name"><UInput v-model="yes.name" :maxlength="ATLAS_TEXT.name" class="w-full" /></UFormField>
          <UFormField label="What it is"><USelect v-model="yes.category" :items="(data?.kinds ?? []).map(k => ({ value: k.key, label: k.name }))" placeholder="Choose" class="w-full" /></UFormField>
          <UFormField label="Roughly where"><USelect v-model="yes.areaId" :items="[{ value: NOWHERE, label: 'Not known, or in no open area' }, ...(data?.areas ?? []).map(a => ({ value: a.id, label: a.name }))]" class="w-full" /></UFormField>
          <p v-if="problem" role="alert" class="text-sm text-error">{{ problem }}</p>
          <div class="flex justify-end gap-2"><UButton label="Not yet" color="neutral" variant="ghost" @click="yes = null" /><UButton type="submit" label="Add it" :loading="busy" /></div>
        </form>
      </template>
    </UModal>
    <UModal v-model:open="noOpen" title="Why not?" description="It isn't proposed again. You can put it back from Answered lately.">
      <template #body>
        <div class="space-y-4">
          <p class="break-words font-medium text-highlighted">{{ no?.name }}</p>
          <p v-if="problem" role="alert" class="text-sm text-error">{{ problem }}</p>
          <div class="flex flex-wrap gap-2"><UButton v-for="(label, key) in LEAD_NOS" :key="key" color="neutral" variant="outline" :label="label" :disabled="busy" @click="decline(key)" /></div>
        </div>
      </template>
    </UModal>
    <UModal v-model:open="pasting" :title="form.id ? 'Paste it again' : 'Paste a page'" description="Open the page yourself, select its words and paste them. Numbers and emails are taken out before they are kept.">
      <template #body>
        <form class="space-y-4" @submit.prevent="send">
          <UFormField label="What it is"><USelect v-model="form.kind" :items="Object.entries(LEAD_PAGE_KINDS).map(([value, label]) => ({ value, label }))" class="w-full" /></UFormField>
          <UFormField label="Its name"><UInput v-model="form.title" :maxlength="LEAD_PAGE.title" placeholder="Eastern Region register, 2026" class="w-full" /></UFormField>
          <UFormField label="Its address"><UInput v-model="form.url" type="url" placeholder="https://" class="w-full" /></UFormField>
          <UFormField label="Its words" :help="`${form.words.length.toLocaleString('en-GB')} of ${LEAD_PAGE.maxChars.toLocaleString('en-GB')} characters. Paste a longer page in parts.`"><UTextarea v-model="form.words" :rows="8" class="w-full" /></UFormField>
          <UFormField label="Worth pasting again?"><USelect v-model="form.again" :items="AGAIN" class="w-full" /></UFormField>
          <p v-if="problem" role="alert" class="text-sm text-error">{{ problem }}</p>
          <div class="flex justify-end gap-2"><UButton label="Cancel" color="neutral" variant="ghost" @click="pasting = false" /><UButton type="submit" label="Keep it for the desk" :loading="busy" /></div>
        </form>
      </template>
    </UModal>
  </div>
</template>
