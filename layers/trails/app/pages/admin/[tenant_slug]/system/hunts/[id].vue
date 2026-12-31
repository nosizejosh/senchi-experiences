<script setup lang="ts">
/**
 * System → Hunts → Cards (#934, D386): a hunt's cards to print, one a
 * treasure, and the list of where each goes for whoever puts them up. The one
 * page that shows the words. Printing leaves out everything but the cards and
 * the list.
 */
import type { HuntCard } from '../../../../../../server/utils/huntData'
import type { SponsorMark } from '../../../../../../shared/utils/sponsor'

const route = useRoute()
const { data, error } = await useFetch<{ title: string, startsAt: string, endsAt: string, crossing: string | null, marshals: Array<{ name: string, phone: string }>, keepAway: string | null, sponsor: SponsorMark | null, cards: HuntCard[] }>(`/api/admin/hunts/${route.params.id}/cards`)
if (error.value || !data.value) throw createError({ statusCode: 404, statusMessage: 'That hunt isn\'t here any more.', fatal: true })
const h = computed(() => data.value!)
const day = computed(() => formatDate(new Date(h.value.startsAt), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }))
const print = () => window.print()
const back = computed(() => route.path.replace(/\/[^/]+\/?$/, ''))
</script>

<template>
  <div class="space-y-6 p-4 sm:p-6">
    <div class="no-print flex flex-wrap items-center justify-between gap-3">
      <div>
        <UButton label="Hunts" icon="i-lucide-arrow-left" color="neutral" variant="link" class="px-0" :to="back" />
        <h1 class="text-xl font-semibold text-highlighted">{{ h.title }}: its cards</h1>
        <p class="max-w-2xl text-sm text-muted">Put them up before the start and take them down after the end. Keep the list to yourself: anyone who sees it has the words.</p>
      </div>
      <UButton label="Print" icon="i-lucide-printer" @click="print" />
    </div>
    <div class="hunt-print space-y-6">
      <section class="hunt-list" aria-labelledby="where-h">
        <h2 id="where-h" class="font-semibold">Where each goes</h2>
        <p class="text-sm">{{ day }}, {{ h.startsAt.slice(11, 16) }} to {{ h.endsAt.slice(11, 16) }}. Marshals: {{ h.marshals.map(m => `${m.name} ${m.phone}`).join(', ') || 'none' }}.<template v-if="h.crossing"> At the crossing: {{ h.crossing }}.</template><template v-if="h.keepAway"> Keep away from: {{ h.keepAway }}</template></p>
        <div class="mt-3 overflow-x-auto" tabindex="0" role="region" aria-label="Where each card goes">
          <table class="w-full text-left text-sm">
            <thead><tr class="border-b border-default"><th class="py-2 pr-4">Word</th><th class="py-2 pr-4">Treasure</th><th class="py-2 pr-4">The players' hint</th><th class="py-2">Spot</th></tr></thead>
            <tbody>
              <tr v-for="c in h.cards" :key="c.word" class="border-b border-default align-top">
                <td class="whitespace-nowrap py-2 pr-4 font-semibold">{{ c.word }}</td><td class="py-2 pr-4">{{ c.name }}</td><td class="py-2 pr-4">{{ c.hint }}</td><td class="whitespace-nowrap py-2">{{ c.lat }}, {{ c.lng }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <section aria-labelledby="cards-h">
        <h2 id="cards-h" class="no-print mb-3 font-semibold">The cards</h2>
        <div class="grid gap-4 sm:grid-cols-2">
          <div v-for="c in h.cards" :key="c.word" class="hunt-card">
            <p class="text-sm">{{ h.title }}</p>
            <p class="hunt-word">{{ c.word }}</p>
            <p>You found it. Stop, open your hunt and type this.</p>
            <p class="text-sm">Please leave the card here for the other teams.</p>
            <div v-if="h.sponsor" class="hunt-sponsor">
              <img v-if="h.sponsor.logo" :src="h.sponsor.logo" alt="" referrerpolicy="no-referrer">
              <p class="text-sm">With thanks to <strong>{{ h.sponsor.name }}</strong></p>
              <p v-if="h.sponsor.line" class="text-sm">{{ h.sponsor.line }}</p>
            </div>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.hunt-card { display: grid; align-content: center; gap: 0.5rem; min-height: 15rem; padding: 1.5rem; border: 2px solid #222; border-radius: 1rem; background: #fff; color: #222; text-align: center; break-inside: avoid; }
.hunt-sponsor { display: grid; justify-items: center; gap: 0.25rem; padding-top: 0.75rem; border-top: 1px solid #ccc; }
.hunt-sponsor img { max-width: 10rem; max-height: 3rem; object-fit: contain; }
.hunt-word { font-size: 2.75rem; line-height: 1.1; font-weight: 800; }
</style>

<style>
@media print {
  body:has(.hunt-print) * { visibility: hidden; }
  .hunt-print, .hunt-print * { visibility: visible; }
  .hunt-print { position: absolute; inset: 0; }
  .hunt-list { break-after: page; }
  .no-print { display: none !important; }
}
</style>
