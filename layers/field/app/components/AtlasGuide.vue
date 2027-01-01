<script setup lang="ts">
/**
 * One entry on the guide (#1128, D514 to D516): the words guests read, which
 * are written here and never taken from the entry's notes, and putting them
 * up or taking them down. Nothing goes up by itself. How many asked to be
 * told is for staff alone. docs/manual/95-guide.md
 */
import { GUIDE_TEXT } from '../../shared/utils/guide'
import type { GuideOffice } from '../../server/utils/guide'

const props = defineProps<{ id: string, /** Bumped when the entry is saved: a yes or a photo right may have changed */ at: string }>()
const toast = useToast()
const { data: read, error, refresh } = await useFetch<GuideOffice>(() => `/api/admin/guide/${props.id}`, { watch: [() => props.at] })
/** The last reading that came: one that fails empties `read`, and would take the words being typed with it */
const data = shallowRef(read.value)
watch(read, (d) => { if (d) data.value = d })
const blank = (d: GuideOffice | undefined) => ({ title: d?.page?.title ?? '', lead: d?.page?.lead ?? '', story: d?.page?.story ?? '', howLong: d?.page?.howLong ?? '', photoId: d?.page?.photoId ?? '', photoAlt: d?.page?.photoAlt ?? '' })
const form = reactive(blank(data.value))
/** What was there when these boxes were filled: a save is refused if somebody else's came between */
const from = ref(blank(data.value))
const seal = ref(data.value?.page?.seal ?? null)
const changed = computed(() => JSON.stringify(form) !== JSON.stringify(from.value))
watch(data, (d) => {
  if (changed.value) return
  from.value = blank(d)
  Object.assign(form, from.value)
  seal.value = d?.page?.seal ?? null
})
const live = computed(() => !!data.value?.page?.publishedOn)
const problem = ref('')
watch(form, () => { problem.value = '' })
const busy = ref('')
const asking = ref<'publish' | 'save' | null>(null)
async function run(key: string, work: () => Promise<unknown>, done: string) {
  busy.value = key
  problem.value = ''
  try {
    await work()
    await refresh()
    toast.add({ title: done, color: 'success' })
  }
  catch (e) { problem.value = asApiError(e)?.data?.statusMessage ?? 'That didn\'t save. Try again.' }
  finally { busy.value = ''; asking.value = null }
}
const save = () => run('save', async () => {
  const sent = { ...form }
  const r = await $fetch<{ seal: string }>(`/api/admin/guide/${props.id}/words`, { method: 'PUT', body: { title: sent.title, lead: sent.lead, story: sent.story, howLong: sent.howLong || null, photoId: sent.photoId || null, photoAlt: sent.photoAlt || null, seal: seal.value, ...(live.value ? { confirm: true } : {}) } })
  from.value = sent
  seal.value = r.seal
}, live.value ? 'Guests read the new words now' : 'Saved')
const publish = () => run('publish', () => $fetch(`/api/admin/guide/${props.id}/publish`, { method: 'POST', body: { confirm: true, seal: seal.value } }), 'It is on the guide')
const off = () => run('off', () => $fetch(`/api/admin/guide/${props.id}/off`, { method: 'POST' }), 'It is off the guide')
const where = computed(() => data.value?.town ? `Near ${data.value.town}` : 'Only its area\'s name: no town we know is close')
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`
</script>

<template>
  <UCard data-atlas-guide>
    <template #header>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="font-semibold text-highlighted">On the guide</h2>
        <UBadge v-if="data" :label="live ? data.block ? 'Hidden' : 'On' : 'Not on it'" :color="live && !data.block ? 'success' : 'neutral'" variant="subtle" />
      </div>
      <p class="text-sm text-muted">What guests read about it. Your notes above are never shown.</p>
    </template>
    <UAlert v-if="error && !data" color="error" variant="subtle" title="This didn't load" :description="asApiError(error)?.data?.statusMessage ?? 'Try again in a moment.'" />
    <div v-else-if="data" class="space-y-4">
      <UAlert v-if="data.block" color="warning" variant="subtle" :title="live ? 'Guests can\'t see it' : 'It can\'t go on the guide yet'" :description="data.block" />
      <UAlert v-if="data.givesAway" color="warning" variant="subtle" title="Its words give them away" description="They name who to ask for, or give their number. Take that out." />
      <p v-if="!data.block && !data.on" class="text-sm text-muted">The guide is switched off, so no guest sees any page yet. Its switch is on the Atlas page.</p>
      <p v-if="data.page" class="text-sm text-muted" data-guide-asked>
        {{ data.asked ? `${people(data.asked)} asked to be told in the last ${data.days} days.` : `Nobody asked to be told in the last ${data.days} days.` }}{{ data.waiting ? ` ${people(data.waiting)} waiting for the message.` : '' }}
      </p>
      <form class="space-y-4" novalidate @submit.prevent="live ? asking = 'save' : save()">
        <UFormField label="Title" help="What they do, in a few words."><UInput v-model="form.title" :maxlength="GUIDE_TEXT.title" placeholder="Night fishing with lamps" class="w-full" /></UFormField>
        <UFormField label="In a sentence" help="The first thing they read: what it is, who with, and roughly where."><UTextarea v-model="form.lead" :rows="2" autoresize :maxlength="GUIDE_TEXT.lead" class="w-full" /></UFormField>
        <UFormField label="What happens"><UTextarea v-model="form.story" :rows="5" autoresize :maxlength="GUIDE_TEXT.story" class="w-full" /></UFormField>
        <UFormField label="How long"><UInput v-model="form.howLong" :maxlength="GUIDE_TEXT.howLong" placeholder="About three hours" class="w-full" /></UFormField>
        <fieldset class="space-y-2">
          <legend class="text-sm font-medium text-highlighted">Photo</legend>
          <p class="text-sm text-muted">{{ !data.photos.length ? 'The scout has none, so its page shows a drawing.' : data.photosAllowed ? 'Choose one, or none for a drawing. Ask anyone who is in it.' : 'We may not use its photos yet: the answer goes under Photos we have. Its page shows a drawing.' }}</p>
          <div v-if="data.photos.length && data.photosAllowed" class="flex flex-wrap gap-2">
            <button type="button" class="grid size-20 place-items-center rounded-md border-2 text-sm focus-visible:outline-2 focus-visible:outline-primary" :class="form.photoId ? 'border-default' : 'border-inverted'" :aria-pressed="!form.photoId" @click="form.photoId = ''">Drawing</button>
            <button v-for="(p, i) in data.photos" :key="p" type="button" class="rounded-md border-2 focus-visible:outline-2 focus-visible:outline-primary" :class="form.photoId === p ? 'border-inverted' : 'border-transparent'" :aria-pressed="form.photoId === p" @click="form.photoId = p"><img :src="`/api/admin/scouts/photos/${p}`" :alt="`Photo ${i + 1}`" loading="lazy" class="size-[4.75rem] rounded object-cover"></button>
          </div>
          <UFormField v-if="form.photoId" label="What the photo shows" help="For guests who can't see it."><UInput v-model="form.photoAlt" :maxlength="GUIDE_TEXT.photoAlt" placeholder="A canoe with a lamp over its side, at night" class="w-full" /></UFormField>
        </fieldset>
        <dl class="grid grid-cols-[5rem_1fr] gap-x-3 gap-y-1 text-sm"><dt class="text-muted">Where</dt><dd>{{ where }}</dd><dt class="text-muted">When</dt><dd>{{ data.when ?? 'Not said: choose its months and days above' }}</dd></dl>
        <p class="text-sm text-muted">Leave out names, numbers, prices, links and how to find it. Until it can be booked its page says only the nearest town.</p>
        <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
        <div class="flex flex-wrap gap-2">
          <UButton type="submit" label="Save the words" size="sm" :color="data.page && !changed ? 'neutral' : 'primary'" :variant="data.page && !changed ? 'outline' : 'solid'" :disabled="!changed" :loading="busy === 'save'" />
          <UButton v-if="!live" label="Put it on the guide" size="sm" :disabled="!data.page || changed || !!data.block" :loading="busy === 'publish'" @click="asking = 'publish'" />
          <UButton v-else label="Take it off" size="sm" color="neutral" variant="outline" :loading="busy === 'off'" @click="off" />
          <UButton v-if="live && !data.block && data.on && data.page?.path" :to="data.page.path" target="_blank" label="See its page" size="sm" color="neutral" variant="ghost" icon="i-lucide-external-link" />
        </div>
      </form>
    </div>

    <UModal :open="!!asking" :title="asking === 'save' ? 'Change what guests read?' : 'Put it on the guide?'" :description="asking === 'save' ? 'It is on the guide, so these words show at once.' : data?.on ? 'Guests, search engines and assistants can read this at once.' : 'The guide is off, so this shows once it is switched on.'" @update:open="v => { if (!v) asking = null }">
      <template #body>
        <div class="space-y-3 text-sm">
          <p class="text-base font-semibold text-highlighted">{{ form.title }}</p>
          <p>{{ form.lead }}</p>
          <p class="whitespace-pre-line">{{ form.story }}</p>
          <p class="text-muted">{{ where }}{{ data?.when ? `. ${data.when}` : '' }}{{ form.howLong ? `. ${form.howLong}` : '' }}</p>
          <p class="border-t border-default pt-3">Check that nothing here tells someone how to find or reach them without us, and that whoever said yes would be happy to read it.</p>
        </div>
      </template>
      <template #footer><UButton :label="asking === 'save' ? 'Show the new words' : 'Put it on the guide'" :loading="!!busy" @click="asking === 'save' ? save() : publish()" /><UButton label="Not yet" color="neutral" variant="ghost" @click="asking = null" /></template>
    </UModal>
  </UCard>
</template>
