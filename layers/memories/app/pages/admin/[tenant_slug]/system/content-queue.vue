<script setup lang="ts">
/**
 * System → Sales → Content queue (#1101, D512, D513): photos guests said may
 * be used publicly, new partners' launch kits, and the words the Growth desk
 * drafts for both. A person approves, downloads and copies; the app posts
 * nothing. Sys-admins only (the server's System guard refuses everyone else,
 * D27; the API checks again). docs/manual/85-content-queue.md
 */
import type { ContentQueuePage } from '../../../../../server/utils/contentQueue'

const { data, refresh, pending, error } = await useFetch<ContentQueuePage>('/api/admin/content-queue', { key: 'admin-content-queue' })
type Photo = ContentQueuePage['photos'][number]
type Partner = ContentQueuePage['partners'][number]
const photo = ref<Photo | null>(null)
const partner = ref<Partner | null>(null)
const writing = computed({ get: () => !!photo.value || !!partner.value, set: (v) => { if (!v) photo.value = partner.value = null } })
/** Closed, then to what was written: it is above, off a phone's screen */
async function done(id: string) {
  writing.value = false
  await refresh()
  await nextTick()
  // The window gives the page its focus back as it closes, and with it the old place
  setTimeout(() => document.querySelector(`[data-content="${id}"]`)?.scrollIntoView({ block: 'start' }), 350)
}
/** Refused, it may still have changed something: a photo left for a person is in the list below */
async function closed() {
  writing.value = false
  await refresh()
}
const month = (m: string) => formatDate(new Date(`${m}-01T00:00:00Z`), { month: 'long', year: 'numeric', timeZone: 'UTC' })
const day = (iso: string) => formatDate(new Date(iso), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const aboutPhoto = (p: Photo) => [p.place, p.occasion, month(p.month)].filter(Boolean).join(', ')
const open = computed(() => data.value?.items.filter(i => i.state !== 'ready' || i.stopped) ?? [])
const ready = computed(() => data.value?.items.filter(i => i.state === 'ready' && !i.stopped) ?? [])
</script>

<template>
  <div class="space-y-6 p-4" data-content-queue>
    <div class="flex items-start justify-between gap-4">
      <div class="space-y-1">
        <h1 class="text-xl font-semibold text-highlighted">Content queue</h1>
        <p class="max-w-3xl text-sm text-muted">Photos guests said may be used publicly, and a launch kit for each new partner. The Growth desk writes the words, you approve them, and you publish them yourself. A partner can take its approved kit from its own Home. Nothing is posted or sent from here.</p>
      </div>
      <UButton icon="i-lucide-refresh-cw" variant="ghost" :loading="pending" aria-label="Refresh" @click="refresh()" />
    </div>

    <UAlert v-if="error" color="error" variant="subtle" title="The queue didn't load" :description="error.statusMessage || 'Try again in a moment.'" />
    <template v-else-if="data">
      <UAlert v-if="!data.on" color="neutral" variant="subtle" icon="i-lucide-power-off" title="The content queue is switched off" description="Guests aren't asked about their photos, and nothing can be written, approved or downloaded. Its switch is at the foot of this page." />
      <UAlert v-else-if="!data.twoStep" color="warning" variant="subtle" title="Turn on two-step sign-in to work here" description="Guests' photos open only for someone with it. It is in Settings, Security." />
      <UAlert v-if="data.on && !data.desk.on" color="warning" variant="subtle" title="The Growth desk isn't working now" :description="`${data.desk.why} See System, AI desks. What is approved already can still be used.`" />

      <UCard v-if="open.length" data-open>
        <template #header><h2 class="font-semibold text-highlighted">To read and approve ({{ open.length }})</h2></template>
        <ul class="divide-y divide-default"><AdminContentQueueItem v-for="i in open" :key="i.id" :item="i" :on="data.on" @changed="refresh()" /></ul>
      </UCard>

      <UCard v-if="data.on" data-photos>
        <template #header><h2 class="font-semibold text-highlighted">Photos you may use ({{ data.photos.length + data.more }})</h2></template>
        <p v-if="!data.photos.length" class="text-sm text-muted">None now. A guest says yes on their own photo in the group's album, and it comes here once the trip is over.</p>
        <ul v-else class="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          <li v-for="p in data.photos" :key="p.id">
            <button type="button" class="w-full space-y-1 rounded-lg text-left disabled:opacity-60" :disabled="!data.twoStep || !data.desk.on" @click="photo = p">
              <img v-if="data.twoStep" :src="`/api/admin/content-queue/photos/${p.id}${p.small ? '?small=1' : ''}`" alt="" class="aspect-square w-full rounded-lg bg-elevated object-cover" loading="lazy">
              <span class="block text-sm font-medium text-highlighted">Write for this photo</span>
              <span class="block text-xs text-muted">{{ aboutPhoto(p) }}<template v-if="p.ai"> · AI was used</template></span>
            </button>
          </li>
        </ul>
        <p v-if="data.photos.length" class="mt-3 text-sm text-muted">At most {{ data.tripPhotos }} from one trip are in the queue at once.</p>
        <p v-if="data.more" class="mt-3 text-sm text-muted">And {{ data.more }} more, once these are done.</p>
        <p v-if="data.early" class="mt-3 text-sm text-muted">{{ data.early === 1 ? '1 more waits' : `${data.early} more wait` }} for {{ data.early === 1 ? 'its trip' : 'their trips' }} to be over.</p>
      </UCard>

      <UCard v-if="data.on" data-partners>
        <template #header><h2 class="font-semibold text-highlighted">New partners without a launch kit ({{ data.partners.length }})</h2></template>
        <p v-if="!data.partners.length" class="text-sm text-muted">None now. A new partner comes here once something of theirs is on sale.</p>
        <ul v-else class="divide-y divide-default">
          <li v-for="p in data.partners" :key="p.id" class="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
            <span class="min-w-0"><span class="block font-medium text-highlighted">{{ p.name }}</span><span class="block text-sm text-muted">Joined {{ day(p.since) }} · {{ p.products.map(x => x.name).join(', ') }}</span></span>
            <UButton size="sm" color="neutral" variant="outline" label="Make their kit" :aria-label="`Make their kit: ${p.name}`" :disabled="!data.twoStep || !data.desk.on" @click="partner = p" />
          </li>
        </ul>
      </UCard>

      <UCard v-if="ready.length" data-ready>
        <template #header><h2 class="font-semibold text-highlighted">Approved ({{ ready.length }})</h2></template>
        <ul class="divide-y divide-default"><AdminContentQueueItem v-for="i in ready" :key="i.id" :item="i" :on="data.on" @changed="refresh()" /></ul>
      </UCard>

      <AdminRuleSettings group="content-queue" @saved="refresh()" />
    </template>

    <UModal v-model:open="writing" :title="partner ? `Launch kit for ${partner.name}` : 'Words for this photo'" :description="partner ? 'A message they can send to their own customers, with a picture and a link.' : 'A caption, a WhatsApp card and a paragraph for the guide.'">
      <template #body>
        <AdminContentQueueWrite v-if="photo" :key="photo.id" :photo="photo" @done="done" @close="closed" />
        <AdminContentQueueWrite v-else-if="partner" :key="partner.id" :partner="partner" @done="done" @close="closed" />
      </template>
    </UModal>
  </div>
</template>
