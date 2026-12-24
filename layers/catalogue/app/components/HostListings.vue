<script setup lang="ts">
/**
 * Catalogue → From partners (#138, D292): what guides, cooks and makers sent
 * this host. Read each one, take it on, send it back or decline it. Taking on
 * a new one makes a draft product, never one on sale. docs/manual/09-catalogue.md
 */
import type { ListingKind } from '../../shared/utils/partnerListing'
import { fetchProblem } from '../../../booking/shared/utils/staff'

interface Row { id: string, kind: ListingKind, partner: string, name: string, submittedAt: string, product: { id: string, status: string } | null, rows: { key: string, label: string, value: string }[], changes: { key: string, label: string, from: string, to: string }[], photos: { src: string, alt: string }[], guestPricePesewas: number | null, guestPriceNow: number | null, priceBasis: string }
type Action = 'accept' | 'changes' | 'decline'

const props = defineProps<{ slug: string }>()
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()
const { data, error, refresh } = await useFetch<{ canEdit: boolean, listings: Row[] }>(() => `/api/host/${props.slug}/listings`)
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

const answering = ref<{ row: Row, action: Action } | null>(null)
const note = ref('')
const busy = ref(false)
const problem = ref('')
const TITLE: Record<Action, string> = { accept: 'Take it on?', changes: 'Send it back?', decline: 'Decline it?' }
const BUTTON: Record<Action, string> = { accept: 'Take it on', changes: 'Send it back', decline: 'Decline' }
function start(row: Row, action: Action) {
  note.value = ''
  problem.value = ''
  answering.value = { row, action }
}
const ready = computed(() => answering.value?.action === 'accept' || note.value.trim().length >= 10)
async function answer() {
  const { row, action } = answering.value!
  busy.value = true
  problem.value = ''
  try {
    const res = await $fetch<{ productId: string | null }>(`/api/host/${props.slug}/listings/${row.id}`, { method: 'POST', body: { action, readAt: row.submittedAt, ...(note.value.trim() ? { note: note.value.trim() } : {}) } })
    toast.add({ title: action === 'accept' ? `You took on ${row.name}` : action === 'changes' ? `Sent back to ${row.partner}` : `${row.name} declined`, description: 'Their owners and admins are emailed.', color: 'success' })
    answering.value = null
    await refresh()
    emit('changed')
    if (action === 'accept' && row.kind === 'new' && res.productId) await navigateTo(`/admin/${props.slug}/catalogue/products/${res.productId}`)
  }
  catch (e) {
    const p = e as { data?: { data?: { blockers?: string[] } } }
    problem.value = [fetchProblem(e).message, ...(p.data?.data?.blockers ?? [])].join(' ')
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="flex max-w-3xl flex-col gap-4">
    <UAlert v-if="error" color="error" variant="subtle" title="Could not load what partners sent" description="Reload the page to try again." />
    <p v-else-if="!data?.listings.length" class="text-sm text-muted">
      Nothing is waiting for you. Partners write experiences, and changes to them, in their own back office and send them here.
    </p>
    <article v-for="l in data?.listings ?? []" :key="l.id" class="flex flex-col gap-3 rounded-lg border border-default p-4">
      <header class="flex flex-wrap items-start justify-between gap-2">
        <div class="min-w-0">
          <h2 class="break-words font-medium text-highlighted">
            {{ l.name }}
          </h2>
          <p class="text-xs text-muted">
            {{ l.partner }}, sent {{ day(l.submittedAt) }}
          </p>
        </div>
        <UBadge :color="l.kind === 'new' ? 'info' : 'neutral'" variant="subtle" :label="l.kind === 'new' ? 'New' : l.product?.status === 'published' ? 'Change to one on sale' : 'Change'" />
      </header>
      <dl v-if="l.kind === 'new'" class="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
        <template v-for="r in l.rows" :key="r.key">
          <dt class="text-muted">
            {{ r.label }}
          </dt><dd class="min-w-0 whitespace-pre-line break-words">
            {{ r.value }}
          </dd>
        </template>
      </dl>
      <dl v-else class="flex flex-col gap-3 text-sm">
        <div v-for="c in l.changes" :key="c.key">
          <dt class="font-medium">
            {{ c.label }}
          </dt>
          <dd class="whitespace-pre-line break-words text-muted">
            Now: {{ c.from }}
          </dd>
          <dd class="whitespace-pre-line break-words">
            Would be: {{ c.to }}
          </dd>
        </div>
      </dl>
      <ul v-if="l.photos.length" class="flex flex-wrap gap-2" aria-label="Photos">
        <li v-for="p in l.photos" :key="p.src">
          <a :href="p.src" target="_blank" rel="noopener noreferrer"><img :src="p.src" :alt="p.alt" class="h-20 w-28 rounded bg-elevated object-cover" loading="lazy"></a>
        </li>
      </ul>
      <p v-if="l.guestPricePesewas != null" class="text-sm">
        Guests would pay <b>{{ formatCedis(l.guestPricePesewas) }} {{ priceBasisLabel(l.priceBasis) }}</b><template v-if="l.guestPriceNow != null && l.guestPriceNow !== l.guestPricePesewas">, now {{ formatCedis(l.guestPriceNow) }}</template>.
      </p>
      <div v-if="data?.canEdit" class="flex flex-wrap gap-2">
        <UButton label="Take it on" size="sm" :aria-label="`Take it on: ${l.name}`" @click="start(l, 'accept')" />
        <UButton label="Send back" size="sm" color="neutral" variant="outline" :aria-label="`Send back: ${l.name}`" @click="start(l, 'changes')" />
        <UButton label="Decline" size="sm" color="neutral" variant="ghost" :aria-label="`Decline: ${l.name}`" @click="start(l, 'decline')" />
      </div>
      <p v-else class="text-sm text-muted">
        Your owners and admins answer these.
      </p>
    </article>

    <UModal :open="!!answering" :title="answering ? TITLE[answering.action] : ''" :description="answering ? `${answering.row.name}, from ${answering.row.partner}` : ''" @update:open="v => { if (!v) answering = null }">
      <template #body>
        <div class="flex flex-col gap-4">
          <p v-if="answering?.action === 'accept'" class="text-sm">
            {{ answering.row.kind === 'new' ? 'It becomes a draft in your catalogue. Guests see it only when you publish it, after you\'ve tried it, their terms are on file and any licence is in date.' : answering.row.product?.status === 'published' ? 'Guests see the change straight away. Bookings already made keep their price.' : 'The change goes onto the product. It stays off sale until you publish it.' }}
          </p>
          <UFormField :label="answering?.action === 'accept' ? 'A note to them (optional)' : answering?.action === 'changes' ? 'What do you need from them?' : 'Why?'" name="listing-note" help="They read this in the back office and by email.">
            <UTextarea v-model="note" :rows="3" maxlength="1000" class="w-full" />
          </UFormField>
          <p v-if="problem" class="text-sm text-error" role="alert">
            {{ problem }}
          </p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Not yet" color="neutral" variant="ghost" @click="answering = null" />
          <UButton :label="answering ? BUTTON[answering.action] : ''" :color="answering?.action === 'decline' ? 'error' : 'primary'" :disabled="!ready" :loading="busy" @click="answer" />
        </div>
      </template>
    </UModal>
  </div>
</template>
