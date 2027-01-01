<script setup lang="ts">
/**
 * Catalogue → Ratings (#742, D334): what guests who went gave each stop, and
 * their words waiting to be read. Owners and admins put words on the page or
 * keep them off it with a reason; only 82Brands leaves a rating out of the
 * average. docs/manual/09-catalogue.md#ratings
 */
import { PRIVATE_REASONS, starsWords, type PrivateReason, type WordsState } from '../../shared/utils/ratings'
import { fetchProblem } from '../../shared/utils/staff'
import type { ShownReply } from '../../server/utils/reviewReplyWork'

interface Row { id: string, code: string, product: string, partner: string, stars: number, words: string | null, wordsState: WordsState, wordsAt: string | null, privateReason: PrivateReason | null, namesGuest: boolean, leftOutReason: string | null, createdAt: string }
interface Data { canEdit: boolean, canLeaveOut: boolean, minRatings: number, replies: Record<string, ShownReply>, products: { id: string, name: string, count: number, average: number, shown: { average: number, count: number } | null, waiting: number, more: number }[], ratings: Row[] }

const props = defineProps<{ slug: string }>()
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()
const { data, error, refresh } = await useFetch<Data>(() => `/api/host/${props.slug}/ratings`)
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const BADGE: Record<WordsState, { label: string, color: 'neutral' | 'success' | 'warning' } | null> = { none: null, waiting: { label: 'To read', color: 'warning' }, shown: { label: 'On the page', color: 'success' }, private: { label: 'Kept off the page', color: 'neutral' } }

/** What guests see of a product's rating now, and when that changes (#1202) */
function onPage(p: Data['products'][number]) {
  const more = `${p.more} more new ${p.more === 1 ? 'rating' : 'ratings'}`
  if (!p.shown) return `Not on its page yet: ${more}.`
  return p.shown.average === p.average && p.shown.count === p.count ? 'On its page.' : `Guests see ${p.shown.average} from ${p.shown.count} until ${more}.`
}

const asking = ref<{ row: Row, what: 'private' | 'leave_out' } | null>(null)
const reason = ref<PrivateReason>()
const why = ref('')
const busy = ref<string | null>(null)
const problem = ref('')
function ask(row: Row, what: 'private' | 'leave_out') {
  reason.value = row.namesGuest ? 'names_someone' : undefined
  why.value = ''
  problem.value = ''
  asking.value = { row, what }
}
const ready = computed(() => asking.value?.what === 'private' ? !!reason.value : why.value.trim().length >= 10)
async function send(row: Row, body: Record<string, unknown>, done: string) {
  busy.value = row.id
  problem.value = ''
  try {
    await $fetch(`/api/host/${props.slug}/ratings/${row.id}`, { method: 'POST', body })
    toast.add({ title: done, color: 'success' })
    asking.value = null
  }
  catch (e) {
    problem.value = fetchProblem(e).message
    if (!asking.value) toast.add({ title: 'Not saved', description: problem.value, color: 'error' })
  }
  finally {
    busy.value = null
    await refresh()
    emit('changed')
  }
}
const answer = () => {
  const { row, what } = asking.value!
  return what === 'private' ? send(row, { action: 'private', wordsAt: row.wordsAt, reason: reason.value }, 'Kept off the page') : send(row, { action: 'leave_out', reason: why.value.trim() }, 'Left out of the average')
}
</script>

<template>
  <div class="flex max-w-3xl flex-col gap-4">
    <UAlert v-if="error" color="error" variant="subtle" title="Could not load the ratings" description="Reload the page to try again." />
    <template v-else>
      <p class="text-sm text-muted">
        Guests rate each stop on their booking page after the trip. You see each rating at once. Guests see the figures move a few ratings at a time, so one guest's is hard to pick out. Their words show on the product's page, with no name, once you've read them. A product's page shows its rating from {{ data?.minRatings }} ratings.
      </p>
      <ul v-if="data?.products.length" class="grid gap-2 sm:grid-cols-2" aria-label="Each product's rating">
        <li v-for="p in data.products" :key="p.id" class="rounded-lg border border-default p-3 text-sm">
          <span class="font-medium text-highlighted">{{ p.name }}</span>
          <span class="block text-muted">{{ p.average }} out of 5, from {{ p.count }} {{ p.count === 1 ? 'rating' : 'ratings' }}. {{ onPage(p) }}</span>
        </li>
      </ul>
      <p v-if="!data?.ratings.length" class="text-sm">
        No ratings yet.
      </p>
      <article v-for="r in data?.ratings ?? []" :key="r.id" class="flex flex-col gap-2 rounded-lg border border-default p-4" :class="r.leftOutReason ? 'opacity-75' : ''">
        <header class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0">
            <h2 class="break-words font-medium text-highlighted">
              {{ starsWords(r.stars) }} for {{ r.product }}
            </h2>
            <p class="text-xs text-muted">
              {{ r.partner }}, booking <NuxtLink :to="`/admin/${slug}/bookings/${r.code}`" class="underline">{{ r.code }}</NuxtLink>, {{ day(r.createdAt) }}
            </p>
          </div>
          <UBadge v-if="BADGE[r.wordsState]" :color="BADGE[r.wordsState]!.color" variant="subtle" :label="BADGE[r.wordsState]!.label" />
        </header>
        <blockquote v-if="r.words" class="break-words border-s-2 border-default ps-3 text-sm">
          {{ r.words }}
        </blockquote>
        <p v-if="r.words && r.namesGuest" class="text-sm text-warning">
          A name from the booking is in these words. Guests are told their name never shows.
        </p>
        <p v-if="r.privateReason" class="text-sm text-muted">
          Why: {{ PRIVATE_REASONS[r.privateReason] }}
        </p>
        <ReviewReplyLine v-if="r.words && data?.replies[r.id]" :reply="data.replies[r.id]!" :code="r.code" :can-act="data.canLeaveOut" @changed="refresh()" />
        <p v-if="r.leftOutReason" class="text-sm">
          Left out of the average by 82Brands: {{ r.leftOutReason }}
        </p>
        <div class="flex flex-wrap gap-2">
          <template v-if="data?.canEdit && r.words">
            <UButton v-if="r.wordsState !== 'shown'" label="Show the words" size="sm" :loading="busy === r.id" :aria-label="`Show the words: ${r.product}, booking ${r.code}`" @click="send(r, { action: 'show', wordsAt: r.wordsAt }, 'The words can show on its page')" />
            <UButton v-if="r.wordsState !== 'private'" label="Keep off the page" size="sm" color="neutral" variant="outline" :aria-label="`Keep off the page: ${r.product}, booking ${r.code}`" @click="ask(r, 'private')" />
          </template>
          <template v-if="data?.canLeaveOut">
            <UButton v-if="r.leftOutReason" label="Count it again" size="sm" color="neutral" variant="ghost" :aria-label="`Count it again: ${r.product}, booking ${r.code}`" @click="send(r, { action: 'count' }, 'Counted again')" />
            <UButton v-else label="Leave it out" size="sm" color="neutral" variant="ghost" :aria-label="`Leave it out: ${r.product}, booking ${r.code}`" @click="ask(r, 'leave_out')" />
          </template>
        </div>
      </article>
      <p v-if="data && !data.canEdit" class="text-sm text-muted">
        Your owners and admins read guests' words.
      </p>
    </template>

    <UModal :open="!!asking" :title="asking?.what === 'private' ? 'Keep these words off the page?' : 'Leave this rating out?'" :description="asking ? `${starsWords(asking.row.stars)} for ${asking.row.product}` : ''" @update:open="v => { if (!v) asking = null }">
      <template #body>
        <div class="flex flex-col gap-4">
          <p class="text-sm">
            {{ asking?.what === 'private' ? 'The stars still count. A low rating or a complaint isn\'t a reason: answer the guest, and put it right.' : 'Only for one that isn\'t a real guest\'s, like a test booking. It stops counting towards the average.' }}
          </p>
          <UFormField v-if="asking?.what === 'private'" label="Why?" name="private-reason">
            <URadioGroup v-model="reason" :items="Object.entries(PRIVATE_REASONS).map(([value, label]) => ({ value, label }))" />
          </UFormField>
          <UFormField v-else label="Why?" name="left-out-reason" help="The host reads this here.">
            <UTextarea v-model="why" :rows="2" maxlength="300" class="w-full" />
          </UFormField>
          <p v-if="problem" class="text-sm text-error" role="alert">
            {{ problem }}
          </p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Not now" color="neutral" variant="ghost" @click="asking = null" />
          <UButton :label="asking?.what === 'private' ? 'Keep off the page' : 'Leave it out'" :disabled="!ready" :loading="!!busy" @click="answer" />
        </div>
      </template>
    </UModal>
  </div>
</template>
