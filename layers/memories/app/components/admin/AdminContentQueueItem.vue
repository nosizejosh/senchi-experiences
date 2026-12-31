<script setup lang="ts">
/**
 * One picture and its words (#1101, D513): read them, change them, approve
 * them, then download, copy or share them. Nothing is posted from here: Share
 * opens this device's own share sheet, and the person picks where it goes. A
 * yes goes to the approvals inbox's own route with the seal it was shown with.
 */
import { PICTURE_MADE_WORDS, CONTENT_PART_WORDS, type ContentWords } from '../../../shared/utils/contentQueue'
import type { ContentQueuePage } from '../../../server/utils/contentQueue'

const props = defineProps<{ item: ContentQueuePage['items'][number], on: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()
const STATE = {
  writing: ['Being written', 'info'], cut_off: ['Cut off half way', 'error'], waiting: ['Waits for your yes', 'warning'], ready: ['Ready to publish', 'success'],
  failed: ['Left for a person', 'error'], declined: ['Declined', 'neutral'], ran_out: ['Ran out', 'neutral'], withdrawn: ['Nothing left to do', 'neutral']
} as const
const state = computed(() => props.item.stopped ? ['Can\'t be used now', 'error'] as const : props.item.usedAt ? ['Published', 'neutral'] as const : STATE[props.item.state as keyof typeof STATE])
const base = computed(() => `/api/admin/content-queue/items/${props.item.id}`)
const editing = ref(false)
const texts = ref<ContentWords>({})
/** What they were changing: somebody else's change since then is theirs to read first, not to write over */
let from = ''
const leaving = ref(false)
const busy = ref('')
const problem = ref('')
const said = (e: unknown) => (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'Try again in a moment.'
async function call(what: string, path: string, body?: Record<string, unknown>): Promise<{ status?: string, result?: string } | null> {
  busy.value = what
  problem.value = ''
  try {
    return await $fetch<{ status?: string, result?: string }>(path, { method: 'POST', body })
  }
  catch (e) {
    problem.value = said(e)
    // Changed or answered meanwhile: what is there now is what to read. What is being typed stays
    if ((e as { status?: number }).status === 409 && !editing.value) emit('changed')
    return null
  }
  finally {
    busy.value = ''
  }
}
function change() {
  texts.value = Object.fromEntries(props.item.parts.map(p => [p.key, p.text]))
  from = props.item.approval!.seal
  problem.value = ''
  editing.value = true
}
async function save() {
  if (!await call('edit', `${base.value}/words`, { seal: from, words: texts.value })) return
  editing.value = false
  toast.add({ title: 'Changed. Read it, then approve it', color: 'success' })
  emit('changed')
}
async function approve() {
  const a = props.item.approval!
  const r = await call('approve', `/api/admin/approvals/${a.id}/approve`, { seal: a.seal })
  if (!r) return
  const ok = r.status === 'approved'
  toast.add({ title: ok ? 'Approved' : 'It needs a look', description: ok ? 'Download the picture, copy the words, and publish them yourself.' : r.result, color: ok ? 'success' : 'error' })
  emit('changed')
}
async function act(what: 'again' | 'ask' | 'out' | 'used', done: string) {
  if (!await call(what, `${base.value}/${what}`)) return
  leaving.value = false
  toast.add({ title: done, color: 'success' })
  emit('changed')
}
async function copy(c: { label: string, text: string }) {
  try {
    await navigator.clipboard.writeText(c.text)
    toast.add({ title: `${c.label} copied`, color: 'success' })
  }
  catch {
    toast.add({ title: 'Not copied', description: 'Your browser didn\'t allow it. Select the words and copy them.', color: 'error' })
  }
}
/** The file as the server names it, asked for each time: its owner may have taken it back since the page opened */
async function picture(): Promise<File | null> {
  busy.value = 'picture'
  problem.value = ''
  try { return new File([await $fetch<Blob>(`${base.value}/picture`, { responseType: 'blob' })], props.item.file!, { type: 'image/jpeg' }) }
  catch (e) {
    // The answer to a request for a file isn't read as words
    problem.value = (e as { status?: number }).status === 409 ? 'It can\'t be used any more. Reload the page to see why.' : 'The picture didn\'t come. Try again in a moment.'
    emit('changed')
    return null
  }
  finally { busy.value = '' }
}
async function download() {
  const f = await picture()
  if (!f) return
  const url = URL.createObjectURL(f)
  Object.assign(document.createElement('a'), { href: url, download: f.name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
const canShare = ref(false)
onMounted(() => { canShare.value = !!navigator.canShare?.({ files: [new File([''], 'a.jpg', { type: 'image/jpeg' })] }) })
async function share(text: string) {
  const f = await picture()
  if (!f) return
  try { await navigator.share({ files: [f], text }) }
  catch (e) { if ((e as Error).name !== 'AbortError') toast.add({ title: 'Not shared', description: 'Download the picture and copy the words instead.', color: 'error' }) }
}
</script>

<template>
  <li class="scroll-mt-32 py-5 first:pt-0 last:pb-0" :data-content="item.id" :data-kind="item.kind" :data-state="item.stopped ? 'stopped' : item.state">
    <div class="grid gap-4 sm:grid-cols-[11rem_minmax(0,1fr)]">
      <img v-if="item.picture" :src="item.picture" :alt="item.shows ? `Photo: ${item.shows}` : `The picture for ${item.title}`" class="aspect-square w-full max-w-44 rounded-lg bg-elevated object-cover" loading="lazy">
      <div v-else class="hidden aspect-square w-full rounded-lg bg-elevated sm:block" aria-hidden="true" />
      <div class="min-w-0 space-y-3">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <p class="font-medium text-highlighted">{{ item.title }}<span class="block text-sm font-normal text-muted">{{ [item.place, PICTURE_MADE_WORDS[item.made]].filter(Boolean).join(' · ') }}</span></p>
          <UBadge :label="state[0]" :color="state[1]" variant="subtle" />
        </div>
        <p v-if="item.stopped" class="text-sm text-error">{{ item.stopped }} What you already published can't be called back from here.</p>
        <template v-else>
          <p v-if="item.people" class="text-sm text-muted">On record: {{ item.people }}<template v-if="item.where"> (kept: {{ item.where }})</template>.</p>
          <p v-if="item.state === 'failed'" class="text-sm text-muted">The desk couldn't write it. Why is in System → AI desks. Try again, or take it out.</p>
          <p v-if="item.state === 'cut_off'" class="text-sm text-muted">The server stopped while it was being written. Write it again.</p>
          <p v-if="item.state === 'writing'" class="text-sm text-muted">Reload the page in a minute.</p>
          <p v-if="item.reason" class="text-sm"><span class="font-medium">Why not:</span> {{ item.reason }}</p>
          <p v-if="item.note" class="text-sm"><span class="font-medium">The desk says:</span> {{ item.note }}</p>
          <p v-if="item.approval?.cannot" class="text-sm text-error">{{ item.approval.cannot }}</p>

          <form v-if="editing" class="space-y-3" @submit.prevent="save">
            <UFormField v-for="p in item.parts" :key="p.key" :label="CONTENT_PART_WORDS[p.key]"><UTextarea v-model="texts[p.key]" class="w-full" :rows="p.key === 'cardTitle' ? 1 : 4" autoresize /></UFormField>
            <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
            <div class="flex gap-2">
              <UButton type="submit" label="Save the change" :loading="busy === 'edit'" />
              <UButton label="Back" color="neutral" variant="ghost" @click="editing = false" />
            </div>
          </form>
          <template v-else>
            <div v-for="c in item.copies" :key="c.key" class="space-y-2 rounded-md bg-elevated/50 p-3" :data-copy="c.key">
              <p class="text-sm font-medium text-highlighted">{{ c.label }}</p>
              <p class="whitespace-pre-line break-words text-sm">{{ c.text }}</p>
              <div class="flex flex-wrap gap-2">
                <UButton size="xs" color="neutral" variant="outline" icon="i-lucide-copy" label="Copy" :aria-label="`Copy: ${c.label}`" @click="copy(c)" />
                <UButton v-if="canShare" size="xs" color="neutral" variant="ghost" icon="i-lucide-share-2" label="Share with the picture" :aria-label="`Share with the picture: ${c.label}`" :disabled="!!busy" @click="share(c.text)" />
              </div>
            </div>
            <template v-if="!item.copies.length">
              <div v-for="p in item.parts" :key="p.key" class="rounded-md bg-elevated/50 p-3">
                <p class="text-sm font-medium text-highlighted">{{ CONTENT_PART_WORDS[p.key] }}</p>
                <p class="whitespace-pre-line break-words text-sm">{{ p.text }}</p>
              </div>
            </template>
            <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
          </template>
        </template>
        <p v-if="item.stopped && problem" class="text-sm text-error" role="alert">{{ problem }}</p>

        <div v-if="!editing" class="flex flex-wrap gap-2">
          <template v-if="!item.stopped">
            <template v-if="item.approval">
              <UButton v-if="!item.approval.cannot" size="sm" label="Approve" :loading="busy === 'approve'" @click="approve" />
              <UButton size="sm" color="neutral" variant="outline" label="Change" :disabled="!!busy" @click="change" />
            </template>
            <UButton v-if="item.copies.length" size="sm" icon="i-lucide-download" label="Download the picture" :loading="busy === 'picture'" @click="download" />
            <UButton v-if="item.copies.length && !item.usedAt" size="sm" color="neutral" variant="outline" icon="i-lucide-check" :label="item.kind === 'kit' ? 'I gave it to them' : 'I published it'" :loading="busy === 'used'" @click="act('used', 'Noted')" />
            <UButton v-if="on && ['declined', 'ran_out', 'withdrawn'].includes(item.state)" size="sm" color="neutral" variant="outline" label="Ask again" :loading="busy === 'ask'" @click="act('ask', 'It waits for a yes again')" />
            <UButton v-if="on && !['writing', 'ready'].includes(item.state)" size="sm" color="neutral" variant="ghost" :label="item.state === 'failed' ? 'Try again' : 'Write it again'" :loading="busy === 'again'" :disabled="!!busy" @click="act('again', 'Written again')" />
          </template>
          <UButton v-if="!leaving" size="sm" color="neutral" variant="ghost" label="Take it out" :disabled="!!busy" @click="leaving = true" />
          <template v-else>
            <UButton size="sm" color="error" variant="outline" label="Take it out, and delete the words" :loading="busy === 'out'" @click="act('out', 'Out of the queue')" />
            <UButton size="sm" color="neutral" variant="ghost" label="Keep it" @click="leaving = false" />
          </template>
        </div>
        <p v-if="busy === 'again'" role="status" class="text-sm text-muted">Writing. It can take a minute.</p>
      </div>
    </div>
  </li>
</template>
