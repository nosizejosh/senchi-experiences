<script setup lang="ts">
/**
 * Catalogue → a stay → Airbnb, Booking.com and other channels (#65, D283).
 * Each channel gives a calendar link we read, and gets one of ours to read.
 * The channel's link is never shown again once saved: it opens that calendar
 * to anyone. docs/manual/09-catalogue.md#channels
 */
import { clashWords, type StayChannel, type ClashParty } from '../../shared/utils/channels'

const props = defineProps<{ host: string, stay: string }>()
interface Feed { id: string, channel: StayChannel, name: string, site: string, closedCounts: boolean, nights: number, lastReadAt: string | null, lastError: string | null, exportedAt: string | null, ourLink: string | null }
interface Answer { canEdit: boolean, notYet: string | null, feeds: Feed[], clashes: Array<{ id: string, onDate: string, parties: ClashParty[] }> }

const toast = useToast()
const url = computed(() => `/api/host/${props.host}/products/${props.stay}/channels`)
const { data, refresh, error } = await useFetch<Answer>(url, { key: `stay-channels-${props.stay}` })
const problem = (e: unknown) => (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'Something went wrong. Try again.'
const day = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const time = (iso: string) => formatDate(new Date(iso), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' })

const items = computed(() => ([
  { label: 'Airbnb', value: 'airbnb' as StayChannel }, { label: 'Booking.com', value: 'booking' as StayChannel }, { label: 'Another channel', value: 'other' as StayChannel }
]).filter(i => i.value === 'other' || !data.value?.feeds.some(f => f.channel === i.value)))
const WHERE: Record<StayChannel, string> = {
  airbnb: 'On Airbnb: the listing\'s calendar → Availability → Connect to another website. Copy the link Airbnb shows.',
  booking: 'In the Booking.com extranet: Rates and availability → Sync calendars. Copy the export link.',
  other: 'The channel\'s calendar export link, often called iCal.'
}
const THERE: Record<StayChannel, string> = {
  airbnb: 'Paste this into Airbnb, on the same page, as the other website\'s calendar link.',
  booking: 'Paste this into Booking.com, on the same page, as the calendar to import.',
  other: 'Paste this into the channel as a calendar to import.'
}

const adding = ref<{ channel: StayChannel, name: string, importUrl: string, closedCounts: boolean } | null>(null)
const busy = ref('')
async function run(what: string, call: () => Promise<unknown>, done?: string) {
  busy.value = what
  try {
    await call()
    if (done) toast.add({ title: done })
    return true
  }
  catch (e) {
    toast.add({ title: 'Not done', description: problem(e), color: 'error' })
    return false
  }
  finally {
    await refresh()
    busy.value = ''
  }
}
async function add() {
  const a = adding.value!
  if (await run('add', () => $fetch(url.value, { method: 'POST', body: { ...a, name: a.name || null } }))) adding.value = null
}
const change = (f: Feed, body: Record<string, unknown>, done?: string) => run(f.id, () => $fetch(`${url.value}/${f.id}`, { method: 'PATCH', body }), done)
const relinking = ref<{ feed: Feed, importUrl: string } | null>(null)
async function relink() {
  if (await change(relinking.value!.feed, { importUrl: relinking.value!.importUrl })) relinking.value = null
}
const sure = ref<{ feed: Feed, what: 'remove' | 'newLink' } | null>(null)
async function doIt() {
  const { feed, what } = sure.value!
  const ok = what === 'remove' ? await run(feed.id, () => $fetch(`${url.value}/${feed.id}`, { method: 'DELETE' })) : await change(feed, { newLink: true })
  if (ok) sure.value = null
}
const handled = (id: string) => run(id, () => $fetch(`/api/host/${props.host}/clashes/${id}`, { method: 'PATCH' }))
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.add({ title: 'Copied' })
  }
  catch { /* the link is on the page to select */ }
}
</script>

<template>
  <UCard id="channels">
    <template #header>
      <h2 class="font-semibold">Airbnb, Booking.com and other channels</h2>
      <p class="text-sm text-muted">Connect the calendars of the same room listed elsewhere (D283). A night sold there closes here, and a night sold here closes there.</p>
    </template>
    <p v-if="error" class="text-sm text-error" role="alert">The channels couldn't be loaded. Reload the page.</p>
    <div v-else-if="data" class="space-y-4">
      <div v-if="data.clashes.length" class="space-y-2 rounded-lg border border-error p-3" role="alert">
        <p class="text-sm font-semibold">{{ data.clashes.length === 1 ? 'A night is sold twice' : `${data.clashes.length} nights are sold twice` }}</p>
        <ul class="space-y-2 text-sm">
          <li v-for="c in data.clashes" :key="c.id" class="flex flex-wrap items-center justify-between gap-2">
            <span class="min-w-0">{{ day(c.onDate) }}: {{ clashWords(c.parties) }}</span>
            <UButton v-if="data.canEdit" size="xs" color="neutral" variant="outline" label="Dealt with" :loading="busy === c.id" @click="handled(c.id)" />
          </li>
        </ul>
        <p class="text-sm text-muted">Move or call one of them before they arrive.{{ data.clashes.some(c => c.parties.some(p => p.via === 'booking' || p.via === 'other')) ? ' Booking.com doesn\'t say whether a night is a booking or a date closed by hand, so check there first.' : '' }}</p>
      </div>

      <p v-if="data.notYet" class="text-sm text-muted">{{ data.notYet }}</p>
      <p v-else-if="!data.feeds.length" class="text-sm text-muted">Not connected to any channel. Connect one before you list this room there.</p>

      <div v-for="f in data.feeds" :key="f.id" class="space-y-3 rounded-lg border border-default p-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-medium">{{ f.name }} <span class="text-sm font-normal text-muted">{{ f.site }}</span></h3>
          <UBadge v-if="f.lastError" color="error" variant="subtle">Can't be read</UBadge>
          <UBadge v-else-if="!f.exportedAt" color="warning" variant="subtle">Not reading ours yet</UBadge>
          <UBadge v-else color="success" variant="subtle">Both ways</UBadge>
        </div>
        <p v-if="f.lastError" class="text-sm text-error" role="alert">{{ f.lastError }} {{ f.lastReadAt ? `Last read ${time(f.lastReadAt)}; its nights from then still count.` : 'It has never been read, so nights sold there are still open here.' }}</p>
        <p class="text-sm">
          <template v-if="f.lastReadAt && !f.lastError">Read {{ time(f.lastReadAt) }}: {{ f.nights === 1 ? '1 night' : `${f.nights} nights` }} taken there. </template>
          {{ f.exportedAt ? `It last read ours ${time(f.exportedAt)}.` : `${f.name} hasn't read our calendar yet, so nights sold here are still open there.` }}
        </p>
        <template v-if="f.ourLink">
          <UFormField :label="`Our calendar, for ${f.name}`" :description="THERE[f.channel]">
            <div class="flex gap-2">
              <UInput :model-value="f.ourLink" readonly class="min-w-0 flex-1 font-mono" @focus="($event.target as HTMLInputElement).select()" />
              <UButton color="neutral" variant="outline" icon="i-lucide-copy" :aria-label="`Copy our calendar link for ${f.name}`" @click="copy(f.ourLink!)" />
            </div>
          </UFormField>
          <USwitch
            v-if="f.channel === 'airbnb'" :model-value="f.closedCounts" label="Dates closed by hand on Airbnb close here too"
            description="Airbnb also shows dates further ahead than it sells as closed. Let it sell 12 months ahead or more, or turn this off." :disabled="!!busy" @update:model-value="v => change(f, { closedCounts: v })"
          />
          <div class="flex flex-wrap gap-2">
            <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-refresh-cw" label="Read now" :loading="busy === f.id" @click="change(f, { read: true })" />
            <UButton size="sm" color="neutral" variant="outline" label="Change its link" @click="relinking = { feed: f, importUrl: '' }" />
            <UButton size="sm" color="neutral" variant="outline" label="New link of ours" @click="sure = { feed: f, what: 'newLink' }" />
            <UButton size="sm" color="error" variant="ghost" label="Disconnect" @click="sure = { feed: f, what: 'remove' }" />
          </div>
        </template>
      </div>

      <form v-if="adding" class="space-y-3 rounded-lg border border-default p-3" @submit.prevent="add">
        <UFormField label="Channel"><USelect v-model="adding.channel" :items="items" class="w-full sm:w-80" /></UFormField>
        <UFormField v-if="adding.channel === 'other'" label="Its name" required><UInput v-model="adding.name" maxlength="60" class="w-full sm:w-80" /></UFormField>
        <UFormField label="Its calendar link" :description="WHERE[adding.channel]" required><UInput v-model="adding.importUrl" class="w-full" placeholder="https://" autocomplete="off" /></UFormField>
        <p class="text-sm text-muted">We read it now, then give you our link to paste there. Anyone with its link can see that calendar, so it isn't shown again.</p>
        <div class="flex gap-2">
          <UButton type="submit" label="Connect" :loading="busy === 'add'" :disabled="!adding.importUrl.trim() || (adding.channel === 'other' && !adding.name.trim())" />
          <UButton color="neutral" variant="ghost" label="Cancel" @click="adding = null" />
        </div>
      </form>
      <UButton v-else-if="data.canEdit && !data.notYet" color="neutral" variant="outline" icon="i-lucide-plus" label="Connect a channel" @click="adding = { channel: items[0]!.value, name: '', importUrl: '', closedCounts: true }" />
    </div>

    <UModal :open="!!relinking" :title="`${relinking?.feed.name}'s calendar link`" @update:open="v => { if (!v) relinking = null }">
      <template #body>
        <UFormField v-if="relinking" label="Its new link" :description="WHERE[relinking.feed.channel]"><UInput v-model="relinking.importUrl" class="w-full" placeholder="https://" autocomplete="off" /></UFormField>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="relinking = null" />
          <UButton label="Save and read it" :loading="!!busy" :disabled="!relinking?.importUrl.trim()" @click="relink" />
        </div>
      </template>
    </UModal>
    <UModal :open="!!sure" :title="sure?.what === 'remove' ? `Disconnect ${sure.feed.name}?` : 'Make a new link of ours?'" @update:open="v => { if (!v) sure = null }">
      <template #body>
        <p class="text-sm">{{ sure?.what === 'remove'
          ? `Nights sold on ${sure.feed.name} will open here at once, and it will stop hearing about nights sold here. Close or remove the listing there first.`
          : `The link ${sure?.feed.name} has now stops working at once. Paste the new one there straight away, or nights sold here stay open there.` }}</p>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="sure = null" />
          <UButton :label="sure?.what === 'remove' ? 'Disconnect' : 'Make a new link'" :color="sure?.what === 'remove' ? 'error' : 'primary'" :loading="!!busy" @click="doIt" />
        </div>
      </template>
    </UModal>
  </UCard>
</template>
