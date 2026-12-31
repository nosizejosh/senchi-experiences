<script setup lang="ts">
/**
 * One pack a scout sent (#1106, D456): the call with its script, the test in
 * person with its checklist, and the draft product once both passed. Made to
 * be used standing at the place, on a phone. docs/manual/78-packs-to-check.md
 */
import { emptyPack, noticeWords, PACK_KINDS, PACK_MODES, PACK_OUTINGS, packDayWords, packGateWords, PHOTO_KINDS, rateWords } from '../../../../../../shared/utils/packs'
import { pinWords } from '../../../../../../shared/utils/scouts'
import { VERIFY_LIMITS, VERIFY_STAGES, waitWords } from '../../../../../../shared/utils/verify'
import type { VerifyPage } from '../../../../../../server/utils/verify'

const route = useRoute()
const toast = useToast()
const id = computed(() => String(route.params.id))
const back = computed(() => `/admin/${route.params.tenant_slug}/system/verify`)
const { data, error, refresh } = await useFetch<VerifyPage>(() => `/api/admin/verify/${id.value}`)
useHead({ title: () => data.value ? `${data.value.name} · Packs to check` : 'Packs to check' })
const day = (iso: string) => formatDate(new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

const busy = ref('')
/** Sends one thing. Refused because it moved meanwhile, the page shows where it is now */
async function send(key: string, path: string, options: { method: 'POST' | 'PUT', body: Record<string, unknown> }, done: Parameters<VerifySend>[3]): Promise<boolean> {
  busy.value = key
  try {
    const answer = await $fetch<Record<string, unknown>>(`/api/admin/verify/${id.value}/${path}`, options)
    toast.add({ title: typeof done === 'string' ? done : done(answer), color: 'success' })
    await refresh()
    return true
  }
  catch (e) {
    const said = asApiError(e)?.data
    toast.add({ title: 'Not saved', description: said?.statusMessage ?? 'No signal? What you filled in is still here. Try again.', color: 'error' })
    if ((said?.data as { reason?: string } | undefined)?.reason === 'moved') await refresh()
    return false
  }
  finally { busy.value = '' }
}
provide('verify-send', send)
provide('verify-busy', busy)

const steps = computed(() => {
  const d = data.value
  if (!d) return []
  const at = d.stage === 'call' ? 0 : d.stage === 'test' ? 1 : d.stage === 'passed' ? d.listed ? 3 : 2 : d.failedAt === 'test' ? 1 : d.failedAt === 'passed' ? 2 : d.calledAt ? 1 : 0
  return ['Call', 'Test', 'Product'].map((label, i) => ({ label, done: i < at, now: i === at }))
})
const k = computed(() => data.value?.pack ?? emptyPack())
const answers = computed(() => [
  ['What a guest buys', k.value.kind && PACK_KINDS[k.value.kind]], ['How it is booked', k.value.bookingMode && PACK_MODES[k.value.bookingMode].label], ['Water or tour', k.value.outing && PACK_OUTINGS[k.value.outing]],
  ['What they charge', k.value.rates.map(r => `${r.label}: ${rateWords(r)}`).join('\n')], ['What is included', k.value.included.join('\n')], ['In their own words', k.value.words], ['Days', packDayWords(k.value.days)], ['Places each time', k.value.places?.toString()],
  ['Notice', k.value.noticeHours == null ? '' : noticeWords(k.value.noticeHours)], ['Where guests meet', k.value.meeting ? [packGateWords(k.value), k.value.meetingNote, pinWords(k.value.meeting)].filter(Boolean).join('\n') : ''], ['The scout\'s last note', data.value?.note]
].map(([label, value]) => ({ label: label!, value: value || 'Not said' })))
const way = computed(() => { const p = k.value.meeting ?? data.value?.pin; return p ? `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}` : '' })

const returning = ref(false)
const why = ref('')
const canReturn = computed(() => !!data.value && !data.value.mine && ['call', 'test', 'passed'].includes(data.value.stage) && !data.value.listed)
async function giveBack() {
  if (await send('back', 'back', { method: 'POST', body: { note: why.value } }, 'Sent back to the scout')) returning.value = false
}
</script>

<template>
  <div class="space-y-4 p-4 pb-24 sm:p-6 sm:pb-24">
    <UButton :to="back" icon="i-lucide-arrow-left" label="Packs to check" color="neutral" variant="ghost" size="sm" />
    <UAlert v-if="error" color="error" variant="subtle" :title="error.statusCode === 404 ? 'No such pack' : 'This pack didn\'t load'" :description="asApiError(error)?.data?.statusMessage ?? 'Try again in a moment.'" />

    <template v-else-if="data">
      <div class="space-y-3">
        <h1 class="break-words text-xl font-semibold text-highlighted">{{ data.name }}</h1>
        <p class="text-sm text-muted">{{ data.area }} · from {{ data.scout ?? 'someone who left' }}, sent {{ day(data.sentAt) }}<template v-if="data.waiting != null"> · waiting {{ waitWords(data.waiting).toLowerCase() }}</template> <UBadge v-if="data.late" label="Late" color="warning" variant="subtle" /></p>
        <ol v-if="data.stage !== 'taken_back'" class="grid max-w-md grid-cols-3 gap-1 text-sm" aria-label="How far it has come">
          <li v-for="s in steps" :key="s.label" class="space-y-1" :aria-current="s.now ? 'step' : undefined"><span class="block h-1.5 rounded-full" :class="s.done || s.now ? 'bg-primary' : 'bg-accented'" /><span :class="s.now ? 'font-semibold text-highlighted' : 'text-muted'">{{ s.label }}<span v-if="s.done" class="sr-only">, done</span></span></li>
        </ol>
      </div>

      <UAlert v-if="data.saidNo && canReturn" color="error" variant="subtle" icon="i-lucide-circle-alert" title="They told the scout no since this was sent" description="It can't pass. Send it back, or ask the scout to log a new visit first." />
      <UAlert v-if="!data.scoutHere && canReturn" color="warning" variant="subtle" icon="i-lucide-user-round-x" title="Whoever found them isn't a scout any more" description="A pack sent back waits until you invite them again in System → Scouts." />
      <UAlert v-if="data.mine && ['call', 'test', 'passed'].includes(data.stage) && !data.listed" color="warning" variant="subtle" icon="i-lucide-user-round-x" title="You brought this partner" description="You can read it here. Somebody else rings them and tries it." />
      <UAlert v-if="data.stage === 'returned'" color="warning" variant="subtle" icon="i-lucide-undo-2" title="Sent back to the scout">
        <template #description><ul v-if="data.why.length" class="list-disc pl-5"><li v-for="w in data.why" :key="w">{{ w }}</li></ul><p v-if="data.failedNote" class="mt-1 whitespace-pre-line">{{ data.failedNote }}</p></template>
      </UAlert>
      <UAlert v-if="data.stage === 'taken_back'" color="neutral" variant="subtle" icon="i-lucide-undo-2" :title="VERIFY_STAGES.taken_back" description="They are changing something. It comes here again when they send it." />

      <div class="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div class="space-y-4">
          <VerifyCall v-if="data.stage === 'call' && !data.mine" :page="data" />
          <VerifyTest v-if="data.stage === 'test' && !data.mine" :page="data" />
          <VerifyProduct v-if="data.stage === 'passed' && !data.mine" :page="data" />
          <VerifyPapers v-if="data.papers.length" :page="data" :open="!data.mine && ['call', 'test', 'passed'].includes(data.stage)" />
          <UCard v-if="data.testedOn && data.stage !== 'test'">
            <template #header><h2 class="font-semibold text-highlighted">The test, {{ day(data.testedOn) }}</h2><p class="text-sm text-muted">By {{ data.tester ?? 'someone who left' }}.</p></template>
            <ul class="space-y-2 text-sm"><li v-for="i in data.asked.filter(a => data!.answers[a.key])" :key="i.key" class="flex gap-3"><span class="w-24 shrink-0 font-medium" :class="data.answers[i.key] === 'no' ? 'text-error' : 'text-highlighted'">{{ { yes: 'Yes', no: 'No', na: 'Doesn\'t apply' }[data.answers[i.key]!] }}</span><span>{{ i.ask }}</span></li></ul>
            <p v-if="data.testNote" class="mt-4 whitespace-pre-line text-sm text-muted">{{ data.testNote }}</p>
          </UCard>
        </div>

        <div class="space-y-4">
          <UCard>
            <template #header><div class="flex items-center justify-between gap-3"><h2 class="font-semibold text-highlighted">The pack</h2><UButton v-if="way" :to="way" target="_blank" label="Directions" icon="i-lucide-map-pin" size="xs" color="neutral" variant="outline" /></div></template>
            <dl class="space-y-3 text-sm"><div v-for="a in answers" :key="a.label"><dt class="text-muted">{{ a.label }}</dt><dd class="whitespace-pre-line break-words text-highlighted">{{ a.value }}</dd></div></dl>
            <ul v-if="data.photos.length" class="mt-4 grid grid-cols-3 gap-2">
              <li v-for="(x, i) in data.photos" :key="x.id"><a :href="`/api/admin/scouts/photos/${x.id}`" target="_blank" rel="noopener"><img :src="`/api/admin/scouts/photos/${x.id}`" :alt="`${PHOTO_KINDS[x.kind]} ${i + 1} of ${data.name}`" loading="lazy" class="aspect-square w-full rounded-md bg-muted object-cover"></a><p v-if="x.kind !== 'photo'" class="mt-1 text-xs text-muted">{{ PHOTO_KINDS[x.kind] }}</p></li>
            </ul>
          </UCard>
          <UCard v-if="data.past.length">
            <template #header><h2 class="font-semibold text-highlighted">Sent before</h2></template>
            <ul class="space-y-3 text-sm"><li v-for="p in data.past" :key="p.id"><p class="text-highlighted">{{ day(p.sentAt) }}: {{ VERIFY_STAGES[p.stage].toLowerCase() }}</p><p v-for="w in p.why" :key="w" class="text-muted">{{ w }}</p><p v-if="p.note" class="whitespace-pre-line text-muted">{{ p.note }}</p></li></ul>
          </UCard>
          <UButton v-if="canReturn" label="Send it back to the scout" icon="i-lucide-undo-2" color="neutral" variant="outline" block @click="why = ''; returning = true" />
        </div>
      </div>
    </template>

    <UModal v-model:open="returning" title="Send it back to the scout?" description="The pack opens again on their phone. Sent again, it starts from the call.">
      <template #body><UAlert v-if="data && !data.scoutHere" color="warning" variant="subtle" class="mb-4" title="Whoever found them isn't a scout any more" description="Nobody can put it right on a phone until you invite them again in System → Scouts." /><UFormField label="What they should put right" help="The scout reads this."><UTextarea v-model="why" :rows="3" autoresize :maxlength="VERIFY_LIMITS.note" class="w-full" /></UFormField></template>
      <template #footer><UButton label="Send it back" :disabled="!why.trim()" :loading="busy === 'back'" @click="giveBack" /><UButton label="Keep it" color="neutral" variant="ghost" @click="returning = false" /></template>
    </UModal>
  </div>
</template>
