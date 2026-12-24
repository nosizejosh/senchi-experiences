<script setup lang="ts">
/**
 * Catalogue → From partners (#138, D292): what guides, cooks and makers sent
 * this host. Read each one, take it on, send it back or decline it. Taking on
 * a new one makes a draft product, never one on sale. docs/manual/09-catalogue.md
 */
import type { ListingKind } from '../../shared/utils/partnerListing'
import type { ProductPhoto } from '../../shared/utils/photos'
import { fetchProblem } from '../../../booking/shared/utils/staff'

interface Row { id: string, kind: ListingKind, partner: string, name: string, submittedAt: string, product: { id: string, status: string } | null, rows: { key: string, label: string, value: string }[], changes: { key: string, label: string, from: string, to: string }[], photos: ProductPhoto[], photosNow: ProductPhoto[], guestPricePesewas: number | null, guestPriceNow: number | null, priceBasis: string }
type Action = 'accept' | 'changes' | 'decline'

const props = defineProps<{ slug: string }>()
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()
const { data, error, refresh } = await useFetch<{ canEdit: boolean, listings: Row[] }>(() => `/api/host/${props.slug}/listings`)
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

const answering = ref<{ row: Row, action: Action } | null>(null)
const note = ref('')
// On water or a guided tour (D7): asked, never guessed, so a licence is never forgotten
const licence = ref<'yes' | 'no'>()
// Taking on a new price is changing a price (#710): it needs a reason, kept in the product's price history
const reason = ref('')
const newPrice = computed(() => answering.value?.action === 'accept' && answering.value.row.kind === 'change' && answering.value.row.changes.some(c => c.key === 'pricePesewas'))
const busy = ref(false)
const problem = ref('')
const TITLE: Record<Action, string> = { accept: 'Take it on?', changes: 'Send it back?', decline: 'Decline it?' }
const BUTTON: Record<Action, string> = { accept: 'Take it on', changes: 'Send it back', decline: 'Decline' }
function start(row: Row, action: Action) {
  note.value = ''
  reason.value = ''
  problem.value = ''
  licence.value = undefined
  answering.value = { row, action }
}
const ready = computed(() => answering.value?.action === 'accept' ? (answering.value.row.kind === 'change' || !!licence.value) && (!newPrice.value || reason.value.trim().length >= 3) : note.value.trim().length >= 10)
async function answer() {
  const { row, action } = answering.value!
  busy.value = true
  problem.value = ''
  try {
    const res = await $fetch<{ productId: string | null }>(`/api/host/${props.slug}/listings/${row.id}`, { method: 'POST', body: { action, readAt: row.submittedAt, ...(action === 'accept' && row.kind === 'new' ? { needsLicence: licence.value === 'yes' } : {}), ...(newPrice.value ? { reason: reason.value.trim(), guestPriceSeen: row.guestPricePesewas } : {}), ...(note.value.trim() ? { note: note.value.trim() } : {}) } })
    toast.add({ title: action === 'accept' ? `You took on ${row.name}` : action === 'changes' ? `Sent back to ${row.partner}` : `${row.name} declined`, description: 'Their owners and admins are emailed.', color: 'success' })
    answering.value = null
    await refresh()
    emit('changed')
    if (action === 'accept' && row.kind === 'new' && res.productId) await navigateTo(`/admin/${props.slug}/catalogue/products/${res.productId}`)
  }
  catch (e) {
    const p = e as { data?: { message?: string, data?: { blockers?: string[] } } }
    problem.value = [p.data?.message ?? fetchProblem(e).message, ...(p.data?.data?.blockers ?? [])].join(' ')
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
        <template v-for="r in l.rows.filter(x => x.key !== 'photos')" :key="r.key">
          <dt class="text-muted">
            {{ r.label }}
          </dt><dd class="min-w-0 whitespace-pre-line break-words">
            {{ r.value }}
          </dd>
        </template>
      </dl>
      <dl v-else class="flex flex-col gap-3 text-sm">
        <div v-for="c in l.changes.filter(x => x.key !== 'photos')" :key="c.key">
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
      <!-- The pictures themselves (#744): what a guest will see is what the host looked at -->
      <template v-if="l.kind === 'new' || l.changes.some(c => c.key === 'photos')">
        <div v-for="set in l.kind === 'new' ? [{ label: 'Photos, the cover first', photos: l.photos }] : [{ label: 'Photos now', photos: l.photosNow }, { label: 'Photos would be', photos: l.photos }]" :key="set.label" class="text-sm">
          <h3 :class="l.kind === 'new' ? 'text-muted' : 'font-medium'">
            {{ set.label }}
          </h3>
          <ul v-if="set.photos.length" class="mt-1 flex flex-wrap gap-3">
            <li v-for="p in set.photos" :key="p.src" class="w-36">
              <a :href="p.src" target="_blank" rel="noopener noreferrer" :aria-label="`Open the photo: ${p.alt}`"><img :src="photoSrc(p.src, 480)" alt="" loading="lazy" class="h-24 w-36 rounded-lg bg-elevated object-cover"></a>
              <span class="mt-1 block break-words text-xs text-muted">{{ p.alt }}</span>
            </li>
          </ul>
          <p v-else class="text-muted">
            None
          </p>
        </div>
      </template>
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
          <UFormField v-if="answering?.action === 'accept' && answering.row.kind === 'new'" label="Is it on water, or a guided tour?" name="needs-licence" help="If it is, their licence and insurance must be on file before you can publish it.">
            <URadioGroup v-model="licence" :items="[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]" />
          </UFormField>
          <UFormField v-if="newPrice" label="Why does the price change?" name="price-reason" help="Kept in the product's price history. You need two-step sign-in on.">
            <UInput v-model="reason" maxlength="300" class="w-full" />
          </UFormField>
          <UFormField :label="answering?.action === 'accept' ? 'A note to them (optional)' : answering?.action === 'changes' ? 'What do you need from them?' : 'Why?'" name="listing-note" :help="answering?.action === 'accept' ? 'They read this by email.' : 'They read this in the back office and by email.'">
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
