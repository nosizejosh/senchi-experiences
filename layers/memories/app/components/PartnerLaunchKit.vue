<script setup lang="ts">
/**
 * A partner's launch kit on its Home (#1364, D513): the picture, the message
 * and its tagged link, once 82Brands approved them and while they may be used.
 * Nothing is sent from here: they copy it, or open their own phone's share
 * sheet. docs/manual/23-partners.md
 */
import type { PartnerKit } from '../../server/utils/contentQueuePartner'

const props = defineProps<{ slug: string }>()
const toast = useToast()
const at = computed(() => `/api/partner/${props.slug}/launch-kit`)
const { data, refresh } = await useFetch<{ kit: PartnerKit | null }>(at, { key: `launch-kit-${props.slug}` })
const kit = computed(() => data.value?.kit ?? null)
const busy = ref('')

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.add({ title: `${what} copied`, color: 'success' })
  }
  catch { toast.add({ title: 'Not copied', description: 'Your browser didn\'t allow it. Select the words and copy them.', color: 'error' }) }
}
/** Asked for each time: the kit may have gone since the page opened */
async function picture(how: string): Promise<File | null> {
  busy.value = how
  try { return new File([await $fetch<Blob>(`${at.value}/picture`, { responseType: 'blob' })], kit.value!.picture.file, { type: 'image/jpeg' }) }
  catch (e) {
    const gone = (e as { status?: number }).status === 404
    toast.add({ title: gone ? 'This kit can\'t be used any more' : 'The picture didn\'t come', description: gone ? 'What it is about isn\'t on sale now, or its photo was taken down. Ask 82Brands for another.' : 'Try again in a moment.', color: 'error' })
    if (gone) await refresh()
    return null
  }
  finally { busy.value = '' }
}
async function download() {
  const f = await picture('download')
  if (!f) return
  const url = URL.createObjectURL(f)
  Object.assign(document.createElement('a'), { href: url, download: f.name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
const canShare = ref(false)
onMounted(() => { canShare.value = !!navigator.canShare?.({ files: [new File([''], 'a.jpg', { type: 'image/jpeg' })] }) })
async function share() {
  const text = kit.value!.message
  const f = await picture('share')
  if (!f) return
  try { await navigator.share({ files: [f], text }) }
  catch (e) { if ((e as Error).name !== 'AbortError') toast.add({ title: 'Not shared', description: 'Download the picture and copy the message instead.', color: 'error' }) }
}
</script>

<template>
  <section v-if="kit" class="flex flex-col gap-3 rounded-xl border border-default p-4" aria-labelledby="launch-kit">
    <div>
      <h2 id="launch-kit" class="text-lg font-semibold text-highlighted">Tell your customers</h2>
      <p class="text-sm text-muted">A picture and a message about {{ kit.about }}, ready to send. Bookings from your link are counted as yours. You send it: nothing goes out from here.</p>
    </div>
    <img :src="kit.picture.src" :alt="kit.picture.alt" class="max-h-64 w-full rounded-lg bg-elevated object-cover" loading="lazy">
    <p class="whitespace-pre-line break-words rounded-lg bg-elevated p-3 text-sm text-default" data-launch-kit="message">{{ kit.message }}</p>
    <div class="flex flex-wrap gap-2">
      <UButton v-if="canShare" icon="i-lucide-share-2" label="Share both" :loading="busy === 'share'" @click="share" />
      <UButton icon="i-lucide-download" label="Download the picture" :color="canShare ? 'neutral' : 'primary'" :variant="canShare ? 'outline' : 'solid'" :loading="busy === 'download'" @click="download" />
      <UButton icon="i-lucide-copy" label="Copy the message" color="neutral" variant="outline" @click="copy(kit.message, 'Message')" />
      <UButton icon="i-lucide-link" label="Copy your link" color="neutral" variant="outline" @click="copy(kit.link, 'Link')" />
    </div>
  </section>
</template>
