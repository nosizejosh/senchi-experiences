<script setup lang="ts">
/**
 * One experience in the atlas (#1109, D453 to D455): how far it has come, all
 * we know of it, who told us, and what might be the same. Saving sends only
 * what changed. Its contact is shown by a tap that is written down.
 * Sys-admins only. docs/manual/77-atlas.md
 */
import { ATLAS_CONSENTS, ATLAS_PAPERS, ATLAS_PHOTO_RIGHTS, ATLAS_SOURCES, ATLAS_STAGE_WORDS, ATLAS_STAGES, ATLAS_TEXT, ATLAS_TRIED, ATLAS_MONTHS } from '../../../../../../shared/utils/atlas'
import { PACK_BASES, PACK_DAYS, PACK_LIMITS } from '../../../../../../shared/utils/packs'
import { categoryName, PROSPECT_STATUSES } from '../../../../../../shared/utils/scouts'
import type { AtlasPage } from '../../../../../../server/utils/atlas'

const route = useRoute()
const toast = useToast()
const id = computed(() => String(route.params.id))
const { data, error, refresh } = await useFetch<AtlasPage>(() => `/api/admin/atlas/${id.value}`)
useHead({ title: () => data.value ? `${data.value.name} · Atlas` : 'Atlas' })
const back = computed(() => `/admin/${route.params.tenant_slug}/system/atlas`)
const failed = (e: unknown, title: string) => toast.add({ title, description: asApiError(e)?.data?.statusMessage ?? 'Try again.', color: 'error' })
const items = <T extends string>(o: Record<T, string>) => (Object.entries(o) as Array<[T, string]>).map(([value, label]) => ({ value, label }))
const day = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const today = new Date().toISOString().slice(0, 10)

// Merged into another since the link was made: that one's address
watch(data, (d) => { if (d && d.id !== id.value) void navigateTo(`${back.value}/${d.id}`, { replace: true }) }, { immediate: true })

const draft = ref(data.value ? atlasDraft(data.value.facts) : null)
const was = ref(data.value ? atlasDraft(data.value.facts) : null)
const changed = computed(() => draft.value && was.value ? draftChanged(draft.value, was.value) : [])
watch(data, (d) => {
  if (!d) return
  // What someone is typing stays; the other boxes take what is saved now
  const typed = copyDraft(draft.value!)
  const mine = Object.fromEntries(changed.value.map(k => [k, typed[k]]))
  was.value = atlasDraft(d.facts)
  draft.value = { ...atlasDraft(d.facts), ...mine }
})
/** Each time the entry is read again: what it says of a yes and its photos decides its page on the guide (#1128) */
const readAt = ref('')
watch(data, () => { readAt.value = new Date().toISOString() })
const problem = ref('')
const busy = ref('')
async function send(body: Record<string, unknown>) {
  const r = await $fetch<{ id: string }>(`/api/admin/atlas/${id.value}`, { method: 'PATCH', body })
  if (r.id === id.value) return await refresh()
  toast.add({ title: 'We had it already, so the two are one entry now', color: 'success' })
  await navigateTo(`${back.value}/${r.id}`)
}
async function save() {
  const r = atlasBody(draft.value!, was.value!)
  problem.value = 'problem' in r ? r.problem : ''
  if ('problem' in r) return
  const sent = copyDraft(draft.value!)
  busy.value = 'save'
  try {
    // What is typed while this is on its way is still a change afterwards
    const before = was.value
    was.value = sent
    try { await send(r.body) }
    catch (e) { was.value = before; throw e }
    toast.add({ title: 'Saved', color: 'success' })
  }
  catch (e) { problem.value = asApiError(e)?.data?.statusMessage ?? 'That didn\'t save. Try again.' }
  finally { busy.value = '' }
}
function undo() {
  draft.value = copyDraft(was.value!)
  problem.value = ''
}
const toggle = (list: number[], n: number) => list.includes(n) ? list.filter(x => x !== n) : [...list, n].sort((a, b) => a - b)

/* ---- the contact ---- */
const contact = ref<{ name: string, phone: string } | null>(null)
/** As it was opened: only a box that was changed is sent, so the scout's phone never becomes a copy of ours */
const opened = ref({ name: '', phone: '' })
/** A tip led us to them, and they don't know yet: what to say first (#1110) */
const heard = ref('')
async function openContact() {
  busy.value = 'contact'
  try {
    const c = data.value!.hasContact ? await $fetch<{ contactName: string | null, contactPhone: string | null, heard: { say: string } | null }>(`/api/admin/atlas/${id.value}/contact`, { method: 'POST' }) : null
    opened.value = { name: c?.contactName ?? '', phone: c?.contactPhone ?? '' }
    heard.value = c?.heard?.say ?? ''
    contact.value = { ...opened.value }
  }
  catch (e) { failed(e, 'Not opened') }
  finally { busy.value = '' }
}
async function saveContact() {
  busy.value = 'contact'
  try {
    const { name, phone } = contact.value!
    const body = { ...(name !== opened.value.name ? { contactName: name.trim() || null } : {}), ...(phone !== opened.value.phone ? { contactPhone: phone.trim() || null } : {}) }
    if (Object.keys(body).length) await send(body)
    contact.value = null
    toast.add({ title: 'Contact saved', color: 'success' })
  }
  catch (e) { failed(e, 'Not saved') }
  finally { busy.value = '' }
}

/* ---- the same thing ---- */
const same = ref('')
const others = computed(() => (data.value?.others ?? []).map(o => ({ value: o.id, label: o.name })))
async function merge(other: string) {
  busy.value = `merge-${other}`
  try {
    await $fetch(`/api/admin/atlas/${other}/merge`, { method: 'POST', body: { into: id.value } })
    same.value = ''
    toast.add({ title: 'One entry now', color: 'success' })
    await refresh()
  }
  catch (e) { failed(e, 'Not merged') }
  finally { busy.value = '' }
}
async function apart(one: string, from: string) {
  busy.value = `apart-${one}`
  try {
    await $fetch(`/api/admin/atlas/${one}/apart`, { method: 'POST', body: { from } })
    toast.add({ title: 'Kept as two', color: 'success' })
    await refresh()
  }
  catch (e) { failed(e, 'Not separated') }
  finally { busy.value = '' }
}
const at = computed(() => data.value ? ATLAS_STAGES.indexOf(data.value.stage) : 0)
const kinds = computed(() => (data.value?.categories ?? []).filter(c => !c.retired || c.key === was.value?.category).map(c => ({ value: c.key, label: c.name })))
const mapLink = computed(() => data.value?.pin ? `https://www.google.com/maps/search/?api=1&query=${data.value.pin.lat},${data.value.pin.lng}` : '')
</script>

<template>
  <div class="space-y-4 p-4 pb-24 sm:p-6 sm:pb-24">
    <UButton :to="back" icon="i-lucide-arrow-left" label="Atlas" color="neutral" variant="ghost" size="sm" />
    <UAlert v-if="error" color="error" variant="subtle" :title="error.statusCode === 404 ? 'No such entry' : 'This entry didn\'t load'" :description="asApiError(error)?.data?.statusMessage ?? 'Try again in a moment.'" />
    <template v-else-if="data && draft">
      <div class="space-y-3">
        <h1 class="break-words text-xl font-semibold text-highlighted">{{ data.name }}</h1>
        <p class="text-sm text-muted">{{ [categoryName(data.category, data.categories), data.area ?? 'In no open area'].join(' · ') }}<template v-if="mapLink"> · <a :href="mapLink" target="_blank" rel="noopener" class="underline">Map</a></template></p>
        <ol class="grid grid-cols-5 gap-1 text-xs sm:max-w-2xl sm:text-sm" aria-label="How far it has come">
          <li v-for="(s, i) in ATLAS_STAGES" :key="s" class="space-y-1" :aria-current="i === at ? 'step' : undefined"><span class="block h-1.5 rounded-full" :class="i <= at ? 'bg-primary' : 'bg-accented'" /><span :class="i === at ? 'font-semibold text-highlighted' : 'text-muted'">{{ ATLAS_STAGE_WORDS[s] }}</span></li>
        </ol>
        <p class="text-highlighted">{{ data.next }} <UBadge v-if="data.off" label="Not counted in its area" color="neutral" variant="subtle" /></p>
      </div>

      <div class="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <form id="entry" class="space-y-4" novalidate @submit.prevent="save">
          <UCard>
            <template #header><h2 class="font-semibold text-highlighted">What and where</h2></template>
            <div class="grid gap-4 sm:grid-cols-2">
              <UFormField label="Name"><UInput v-model="draft.name" :maxlength="ATLAS_TEXT.name" class="w-full" /></UFormField>
              <UFormField label="What it is"><USelect v-model="draft.category" :items="kinds" class="w-full" /></UFormField>
              <UFormField label="Pin" help="Two numbers, as Google Maps copies them."><UInput v-model="draft.pin" placeholder="6.20361, 0.08912" class="w-full" /></UFormField>
              <UFormField v-if="!draft.pin.trim()" label="Or roughly where"><USelect v-model="draft.areaId" :items="[{ value: 'none', label: 'Not known' }, ...data.areas.map(a => ({ value: a.id, label: a.name }))]" class="w-full" /></UFormField>
              <UFormField label="Where we heard of it"><UInput v-model="draft.sourceNote" :maxlength="ATLAS_TEXT.sourceNote" class="w-full" /></UFormField>
              <UFormField label="What happens there" class="sm:col-span-2"><UTextarea v-model="draft.about" :rows="4" autoresize :maxlength="ATLAS_TEXT.about" class="w-full" /></UFormField>
            </div>
          </UCard>

          <UCard>
            <template #header><h2 class="font-semibold text-highlighted">Who may say yes</h2></template>
            <div class="grid gap-4 sm:grid-cols-2">
              <UFormField label="Who it is" help="The owner, a chief, a family."><UInput v-model="draft.consentWho" :maxlength="ATLAS_TEXT.consentWho" class="w-full" /></UFormField>
              <div class="grid grid-cols-2 gap-4"><UFormField label="Their answer"><USelect v-model="draft.consent" :items="items(ATLAS_CONSENTS)" class="w-full" /></UFormField><UFormField v-if="draft.consent !== 'not_asked'" label="On"><UInput v-model="draft.consentOn" type="date" :max="today" class="w-full" /></UFormField></div>
              <USwitch v-model="draft.notForSale" label="None of it is for sale" description="It stays here so nobody asks again, and is never listed." class="sm:col-span-2" />
              <UFormField v-if="!draft.notForSale" label="Parts that aren't for sale"><UTextarea v-model="draft.notSold" :rows="2" autoresize :maxlength="ATLAS_TEXT.notSold" class="w-full" /></UFormField>
              <UFormField label="Not to be photographed"><UTextarea v-model="draft.notPhotographed" :rows="2" autoresize :maxlength="ATLAS_TEXT.notPhotographed" class="w-full" /></UFormField>
              <UFormField label="Photos we have"><USelect v-model="draft.photoRights" :items="items(ATLAS_PHOTO_RIGHTS)" class="w-full" /></UFormField>
              <UFormField label="Who took them, and what they agreed to"><UInput v-model="draft.photoRightsNote" :maxlength="ATLAS_TEXT.photoRightsNote" class="w-full" /></UFormField>
            </div>
          </UCard>

          <UCard>
            <template #header><h2 class="font-semibold text-highlighted">What they offer</h2><p class="text-sm text-muted">What a scout's pack says is here already. What you change is yours, and the scout's pack stays as it is.</p></template>
            <div class="space-y-4">
              <fieldset class="space-y-2">
                <legend class="mb-1 text-sm font-medium text-highlighted">Rates</legend>
                <div v-for="(r, i) in draft.rates" :key="i" class="grid grid-cols-[minmax(0,1fr)_6rem] gap-2 sm:grid-cols-[minmax(0,1fr)_8rem_9rem_auto]">
                  <UInput v-model="r.label" :maxlength="PACK_LIMITS.rateLabel" placeholder="Adult" :aria-label="`What price ${i + 1} is for`" /><UInput v-model="r.cedis" inputmode="decimal" placeholder="GH₵" :aria-label="`Price ${i + 1} in cedis`" /><USelect v-model="r.basis" :items="items(PACK_BASES)" :aria-label="`What price ${i + 1} is per`" /><UButton icon="i-lucide-x" color="neutral" variant="ghost" :aria-label="`Take off price ${i + 1}`" class="justify-self-end" @click="draft.rates.splice(i, 1)" />
                </div>
                <div class="flex flex-wrap items-center gap-4"><UButton v-if="draft.rates.length < PACK_LIMITS.rates" icon="i-lucide-plus" label="Add a price" size="sm" color="neutral" variant="outline" @click="draft.rates.push({ label: '', cedis: '', basis: 'per_person' })" /><UCheckbox v-if="draft.rates.length" v-model="draft.rateInWriting" label="They gave these in writing" /></div>
              </fieldset>
              <fieldset><legend class="mb-1 text-sm font-medium text-highlighted">Days</legend><div class="flex flex-wrap gap-1"><UButton v-for="[n, name] in PACK_DAYS" :key="n" :label="name" size="sm" color="neutral" :variant="draft.days.includes(n) ? 'solid' : 'outline'" :aria-pressed="draft.days.includes(n)" @click="draft.days = toggle(draft.days, n)" /></div></fieldset>
              <fieldset><legend class="mb-1 text-sm font-medium text-highlighted">Months it is on</legend><div class="flex flex-wrap gap-1"><UButton v-for="(name, i) in ATLAS_MONTHS" :key="name" :label="name" size="sm" color="neutral" :variant="draft.months.includes(i + 1) ? 'solid' : 'outline'" :aria-pressed="draft.months.includes(i + 1)" @click="draft.months = toggle(draft.months, i + 1)" /><UButton label="All year" size="sm" color="neutral" variant="ghost" @click="draft.months = ATLAS_MONTHS.map((_, i) => i + 1)" /></div></fieldset>
              <div class="grid gap-4 sm:grid-cols-2">
                <UFormField label="About the season"><UInput v-model="draft.seasonNote" :maxlength="ATLAS_TEXT.seasonNote" placeholder="Best after the first rains" class="w-full" /></UFormField>
                <UFormField label="Guests they take each time"><UInput v-model="draft.places" inputmode="numeric" class="w-full" /></UFormField>
                <UFormField label="Where guests meet them" help="A pin, as two numbers."><UInput v-model="draft.meeting" placeholder="6.20361, 0.08912" class="w-full" /></UFormField>
                <UFormField label="What to look for there"><UInput v-model="draft.meetingNote" :maxlength="PACK_LIMITS.meetingNote" class="w-full" /></UFormField>
                <UFormField label="Getting there" help="The road, the steps, the path when it rains, and who would struggle." class="sm:col-span-2"><UTextarea v-model="draft.accessNote" :rows="2" autoresize :maxlength="ATLAS_TEXT.accessNote" class="w-full" /></UFormField>
              </div>
              <fieldset class="space-y-2">
                <legend class="mb-1 text-sm font-medium text-highlighted">Papers we have seen</legend>
                <p v-if="data.facts.licences || data.facts.insurances" class="text-sm text-muted">The scout photographed {{ [data.facts.licences ? 'the licence' : '', data.facts.insurances ? 'the insurance' : ''].filter(Boolean).join(' and ') }}: see Scouts.</p>
                <div v-for="(p, i) in draft.papers" :key="i" class="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 sm:max-w-lg"><USelect v-model="p.kind" :items="items(ATLAS_PAPERS)" :aria-label="`Paper ${i + 1}`" /><UInput v-model="p.until" type="date" :aria-label="`Paper ${i + 1} runs out on`" /><UButton icon="i-lucide-x" color="neutral" variant="ghost" :aria-label="`Take off paper ${i + 1}`" @click="draft.papers.splice(i, 1)" /></div>
                <UButton v-if="draft.papers.length < ATLAS_TEXT.papers" icon="i-lucide-plus" label="Add a paper and the day it runs out" size="sm" color="neutral" variant="outline" @click="draft.papers.push({ kind: 'licence', until: '' })" />
              </fieldset>
            </div>
          </UCard>

          <UCard>
            <template #header><h2 class="font-semibold text-highlighted">Checked, tried, on sale</h2></template>
            <div class="grid gap-4 sm:grid-cols-2">
              <UFormField label="Checked with them on" :help="data.facts.packIn ? 'Our call about a scout\'s pack counts as this.' : data.by.verified ? `By ${data.by.verified}.` : 'A visit or a call: the rates, the days, and that they agree.'"><UInput v-model="draft.verifiedOn" type="date" :max="today" class="w-full" /></UFormField>
              <UFormField label="Guests book it as" help="Only what is published makes it bookable."><USelectMenu :model-value="draft.productId" :items="[{ value: 'none', label: 'Nothing yet' }, ...data.products.map(p => ({ value: p.id, label: p.status === 'published' ? p.name : `${p.name} (not published)` }))]" value-key="value" class="w-full" @update:model-value="v => { draft!.productId = v }" /></UFormField>
              <UFormField label="Tried in person on" :help="data.by.tried ? `By ${data.by.tried}.` : undefined"><UInput v-model="draft.triedOn" type="date" :max="today" class="w-full" /></UFormField>
              <UFormField label="Verdict"><USelect v-model="draft.triedResult" :items="[{ value: 'none', label: 'Not tried' }, ...items(ATLAS_TRIED)]" class="w-full" /></UFormField>
              <UFormField label="Notes on trying it" class="sm:col-span-2"><UTextarea v-model="draft.triedNote" :rows="3" autoresize :maxlength="ATLAS_TEXT.triedNote" class="w-full" /></UFormField>
            </div>
          </UCard>
        </form>

        <div class="space-y-4">
          <UCard>
            <template #header><h2 class="font-semibold text-highlighted">Who to ask for</h2></template>
            <form v-if="contact" class="space-y-3" @submit.prevent="saveContact">
              <UFormField label="Name"><UInput v-model="contact.name" :maxlength="ATLAS_TEXT.contactName" autocomplete="off" class="w-full" /></UFormField>
              <UFormField label="Phone"><UInput v-model="contact.phone" type="tel" autocomplete="off" placeholder="024 123 4567" class="w-full" /></UFormField>
              <p v-if="heard" class="text-sm text-muted">Somebody's tip led us to them, and they don't know yet. Say first: “{{ heard }}”</p>
              <div class="flex flex-wrap gap-2"><UButton type="submit" label="Save" size="sm" :loading="busy === 'contact'" /><UButton v-if="contact.phone" :to="`tel:${contact.phone}`" label="Call" icon="i-lucide-phone" size="sm" color="neutral" variant="outline" /><UButton label="Close" size="sm" color="neutral" variant="ghost" @click="contact = null" /></div>
            </form>
            <template v-else>
              <p class="mb-3 text-sm text-muted">{{ data.hasContact ? 'Opening it is written down with your name.' : 'Nobody yet.' }}</p>
              <UButton :label="data.hasContact ? 'Show contact' : 'Add a contact'" :icon="data.hasContact ? 'i-lucide-eye' : 'i-lucide-plus'" color="neutral" variant="outline" size="sm" :loading="busy === 'contact'" @click="openContact" />
            </template>
          </UCard>

          <AtlasGuide :id="data.id" :at="readAt" />

          <UCard>
            <template #header><h2 class="font-semibold text-highlighted">Who told us</h2></template>
            <ul class="divide-y divide-default text-sm">
              <li v-for="r in data.reports" :key="r.id" class="space-y-1 py-3 first:pt-0 last:pb-0">
                <p class="font-medium text-highlighted">{{ r.source === 'scout' && r.scout ? r.scout : ATLAS_SOURCES[r.source] }}, {{ day(r.on) }}</p>
                <p v-if="data.reports.length > 1" class="break-words">{{ r.name }}</p>
                <p v-if="r.status" class="text-muted">{{ PROSPECT_STATUSES[r.status] }}</p>
                <p v-if="r.sourceNote" class="break-words text-muted">{{ r.sourceNote }}</p>
                <div v-if="!r.first" class="flex flex-wrap items-center justify-between gap-2"><span class="text-muted">{{ r.how === 'phone' ? 'Merged: the same phone' : r.how === 'name' ? 'Merged: the same name' : 'Merged by hand' }}</span><UButton label="Separate" size="xs" color="neutral" variant="outline" :loading="busy === `apart-${r.id}`" :aria-label="`Separate ${r.name}`" @click="apart(r.id, data!.id)" /></div>
              </li>
            </ul>
          </UCard>

          <UCard>
            <template #header><h2 class="font-semibold text-highlighted">The same thing as</h2></template>
            <ul v-if="data.pairs.length" class="mb-4 divide-y divide-default text-sm">
              <li v-for="p in data.pairs" :key="p.other.id" class="space-y-2 py-3 first:pt-0">
                <p><NuxtLink :to="`${back}/${p.other.id}`" class="break-words font-medium text-highlighted hover:underline">{{ p.other.name }}</NuxtLink> <span class="text-muted">{{ p.by === 'phone' ? 'has the same phone' : 'has a name like it' }}</span></p>
                <div class="flex gap-2"><UButton label="One" size="xs" :loading="busy === `merge-${p.other.id}`" :aria-label="`${p.other.name} is this one`" @click="merge(p.other.id)" /><UButton label="Two" size="xs" color="neutral" variant="outline" :aria-label="`${p.other.name} is another one`" @click="apart(data!.id, p.other.id)" /></div>
              </li>
            </ul>
            <div class="flex gap-2"><USelectMenu v-model="same" :items="others" value-key="value" placeholder="Choose an entry" aria-label="An entry that is the same thing" class="min-w-0 grow" /><UButton label="Merge" color="neutral" variant="outline" :disabled="!same" :loading="!!same && busy === `merge-${same}`" @click="merge(same)" /></div>
          </UCard>
        </div>
      </div>

      <div v-if="changed.length || problem" class="sticky bottom-4 z-10 flex flex-wrap items-center justify-end gap-3 rounded-lg border border-default bg-default p-3 shadow-lg">
        <p v-if="problem" class="grow text-sm text-error" role="alert">{{ problem }}</p>
        <UButton label="Undo" color="neutral" variant="ghost" @click="undo" />
        <UButton type="submit" form="entry" label="Save" :loading="busy === 'save'" :disabled="!changed.length" />
      </div>
    </template>
  </div>
</template>
