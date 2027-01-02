<script setup lang="ts">
/** The licence and insurance photos a pack came with (#1104, D489): what the Supply desk read off each is a suggestion, and only what a person confirms, with the photo beside it, is written down */
import { PACK_PAPERS, type PackPaper } from '../../shared/utils/packReadingPapers'
import { PHOTO_KINDS } from '../../shared/utils/packs'
import type { VerifyPage } from '../../server/utils/verify'

const props = defineProps<{ page: VerifyPage, /** This person may confirm */ open: boolean }>()
const { send, busy } = useVerifySend()
type Paper = VerifyPage['papers'][number]
const kinds = Object.entries(PACK_PAPERS).map(([value, label]) => ({ value: value as PackPaper, label }))
const day = (iso: string) => formatDate(new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const STATUS = { valid: { label: 'In date', color: 'success' }, expiring: { label: 'Runs out soon', color: 'warning' }, expired: { label: 'Out of date', color: 'error' }, missing: { label: 'No date', color: 'warning' } } as const

interface Form { paper?: PackPaper, day: string, none: boolean }
/** What each form holds: what was confirmed, or nothing. A reading never fills one in by itself */
const forms = reactive<Record<string, Form>>({})
const why = reactive<Record<string, string>>({})
const filled = (p: Paper): Form => ({ paper: p.confirmed?.paper, day: p.confirmed?.expiresOn ?? '', none: !!p.confirmed && !p.confirmed.expiresOn })
watchEffect(() => { for (const p of props.page.papers) forms[p.id] ??= filled(p) })
/** Those opened to be changed after they were confirmed */
const changing = reactive(new Set<string>())
/** With what is there now, never what somebody typed and left */
function change(p: Paper) {
  forms[p.id] = filled(p)
  changing.add(p.id)
}
const asks = (p: Paper) => props.open && (!p.confirmed || changing.has(p.id))
const ready = (f: Form) => !!f.paper && (f.none || !!f.day)
const read = (p: Paper) => send(`read-${p.id}`, `papers/${p.id}/read`, { method: 'POST', body: {} }, (a) => {
  why[p.id] = typeof a.why === 'string' ? `${a.why}${a.task ? ' It is a task in System → AI desks too.' : ''}` : ''
  return why[p.id] ? 'Not read this time' : 'Read. Hold it against the photo'
})
const record = (p: Paper) => send(`record-${p.id}`, `papers/${p.id}/record`, { method: 'POST', body: { seen: p.confirmed!.at } }, 'It is the partner\'s check now')
const partnerPage = computed(() => props.page.checksAt && `/admin/${props.page.checksAt.host}/catalogue/partners/${props.page.checksAt.partnershipId}`)
async function confirm(p: Paper) {
  const f = forms[p.id]!
  if (await send(`paper-${p.id}`, `papers/${p.id}`, { method: 'PUT', body: { paper: f.paper, expiresOn: f.none ? null : f.day, seen: p.confirmed?.at ?? null } }, 'Written down')) changing.delete(p.id)
}
function useDay(id: string, value: string) {
  forms[id]!.day = value
  forms[id]!.none = false
}
</script>

<template>
  <UCard>
    <template #header><h2 class="font-semibold text-highlighted">Licence and insurance</h2><p class="text-sm text-muted">{{ open ? 'Write down what each paper is and its last day. Look at the photo itself.' : 'What each paper is, and its last day.' }}</p></template>
    <p v-if="open && page.checksAt && page.papers.some(p => p.check?.state === 'offered')" class="mb-4 text-sm">Record these papers as {{ page.checksAt.partner }}'s checks, so nobody types them again. The photo goes into the host's Files with the day of the test, {{ day(page.testedOn!) }}, as the day somebody saw it.</p>
    <ul class="space-y-6">
      <li v-for="(p, i) in page.papers" :key="p.id" class="grid gap-4 sm:grid-cols-[10rem_minmax(0,1fr)]" :data-paper="p.id">
        <a :href="`/api/admin/scouts/photos/${p.id}`" target="_blank" rel="noopener" class="block w-40"><img :src="`/api/admin/scouts/photos/${p.id}`" :alt="`Paper ${i + 1}, added as ${PHOTO_KINDS[p.kind].toLowerCase()}. Opens large in a new tab`" loading="lazy" class="aspect-[3/4] w-full rounded-md bg-muted object-cover"></a>
        <div class="min-w-0 space-y-3">
          <h3 class="font-medium text-highlighted">Paper {{ i + 1 }}, added as {{ PHOTO_KINDS[p.kind].toLowerCase() }}</h3>
          <div v-if="p.confirmed && !changing.has(p.id)" class="space-y-1 text-sm">
            <p class="text-highlighted">{{ PACK_PAPERS[p.confirmed.paper] }} <UBadge :label="STATUS[p.confirmed.status].label" :color="STATUS[p.confirmed.status].color" variant="subtle" /></p>
            <p>{{ p.confirmed.expiresOn ? `Runs out on ${day(p.confirmed.expiresOn)}.` : 'It shows no last day. Ask them for one.' }}</p>
            <p class="text-muted">Confirmed by {{ p.confirmed.by ?? 'someone who left' }}, {{ day(p.confirmed.at) }}.</p>
            <template v-if="p.check && page.checksAt && partnerPage">
              <p v-if="p.check.state === 'recorded'">On <ULink :to="partnerPage" class="underline">{{ page.checksAt.partner }}'s page</ULink> as a check, seen on {{ day(p.check.on) }}.</p>
              <p v-else-if="p.check.state === 'not'" class="text-warning">Not a partner check yet. {{ p.check.why }}</p>
            </template>
            <div v-if="open" class="flex flex-wrap gap-2 pt-1">
              <UButton v-if="p.check?.state === 'offered'" label="Record it as their check" size="sm" :aria-label="`Record it as their check: paper ${i + 1}`" :loading="busy === `record-${p.id}`" @click="record(p)" />
              <UButton label="Change it" color="neutral" variant="outline" size="sm" :aria-label="`Change it: paper ${i + 1}`" @click="change(p)" />
            </div>
          </div>
          <p v-else-if="!open" class="text-sm text-muted">Nobody has confirmed it yet.</p>
          <template v-if="asks(p)">
            <div v-if="p.reading" class="space-y-2 rounded-lg border border-default p-3 text-sm" :aria-label="`What the AI read on paper ${i + 1}`" role="group">
              <p class="text-muted">Read by AI. Check it against the photo.</p>
              <div v-if="p.reading.paper" class="flex flex-wrap items-center justify-between gap-2"><p class="text-highlighted">{{ PACK_PAPERS[p.reading.paper] }}</p><UButton label="Use it" size="xs" color="neutral" variant="subtle" :aria-label="`Use it: the kind of paper ${i + 1}`" @click="forms[p.id]!.paper = p.reading.paper" /></div>
              <div v-if="p.reading.expiresOn" class="flex flex-wrap items-center justify-between gap-2"><p class="text-highlighted">Runs out on {{ day(p.reading.expiresOn) }}<span class="block text-muted">On the paper: {{ p.reading.written }}</span></p><UButton label="Use it" size="xs" color="neutral" variant="subtle" :aria-label="`Use it: the last day of paper ${i + 1}`" @click="useDay(p.id, p.reading.expiresOn)" /></div>
              <ul v-if="p.reading.mind.length" class="list-disc space-y-1 pl-4 text-warning"><li v-for="m in p.reading.mind" :key="m">{{ m }}</li></ul>
            </div>
            <UAlert v-if="why[p.id] || page.papersOff" color="neutral" variant="subtle" :title="why[p.id] || `The Supply desk can't read it now. ${page.papersOff}`" />
            <p v-else-if="!p.deskMayRead" class="text-sm text-muted">Read this one yourself. The scout's phone took it before our privacy notice said an AI may look at papers.</p>
            <UButton v-if="!page.papersOff && p.deskMayRead" :label="p.reading ? 'Read it again' : 'Read it with AI'" color="neutral" variant="subtle" size="sm" :aria-label="`${p.reading ? 'Read it again' : 'Read it with AI'}: paper ${i + 1}`" :loading="busy === `read-${p.id}`" @click="read(p)" />
            <form v-if="forms[p.id]" class="grid gap-3 sm:grid-cols-2" @submit.prevent="confirm(p)">
              <UFormField label="What it is" class="sm:col-span-2"><USelect v-model="forms[p.id]!.paper" :items="kinds" placeholder="Choose" class="w-full" /></UFormField>
              <UFormField label="Its last day" help="As the paper says it."><UInput v-model="forms[p.id]!.day" type="date" :disabled="forms[p.id]!.none" class="w-full" /></UFormField>
              <UCheckbox v-model="forms[p.id]!.none" label="It shows no last day" class="self-center" />
              <div class="flex flex-wrap gap-2 sm:col-span-2"><UButton type="submit" label="Confirm it" :aria-label="`Confirm it: paper ${i + 1}`" :disabled="!ready(forms[p.id]!)" :loading="busy === `paper-${p.id}`" /><UButton v-if="p.confirmed" label="Leave it as it was" color="neutral" variant="ghost" @click="changing.delete(p.id)" /></div>
            </form>
          </template>
        </div>
      </li>
    </ul>
  </UCard>
</template>
