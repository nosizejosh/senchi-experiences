<script setup lang="ts">
/**
 * Home's card for what AI assistants bring this host (#409, D130), in Home's
 * dates: bookings they made through the public API, and bookings from guests
 * their links sent, each with how many are booked and what that's worth.
 * From GET /api/host/:slug/assistants. A sys-admin also gets a link to
 * System → AI and agents for visits and API calls. Each number and each
 * assistant opens those bookings in Bookings, for every role (#431).
 */
import type { Range } from '#layers/shell/types'

interface Way { bookings: number, booked: number, bookedPesewas: number, by: Array<{ who: string, bookings: number, booked: number, bookedPesewas: number }> }
interface Assistants { from: string, to: string, names: Record<string, string>, made: Way, sent: Way }

const props = defineProps<{ range: Range }>()
const route = useRoute()
const { user } = useAuth()
const sysAdmin = computed(() => (user.value as { role?: string } | null)?.role === 'sys-admin')

const ghanaDay = (d: Date) => d.toISOString().slice(0, 10)
const { data, error } = await useFetch<Assistants>(() => `/api/host/${route.params.tenant_slug}/assistants`, {
  query: computed(() => ({ from: ghanaDay(props.range.start), to: ghanaDay(props.range.end) }))
})

const cedis = (p: number) => `GH₵${(p / 100).toLocaleString('en-GH', { maximumFractionDigits: 0 })}`
const name = (who: string) => data.value?.names[who] ?? who
const ways = computed(() => data.value
  ? [
      { key: 'made', title: 'Made by assistants', hint: 'Made through the public API for a person, who agrees to the terms and pays on the booking page', way: data.value.made },
      { key: 'sent', title: 'Sent by assistants', hint: 'Guests who came from an assistant\'s link and booked on the site', way: data.value.sent }
    ]
  : [])
// The bookings behind a number: made in Home's dates, any trip date (#431)
const bookingsLink = (way: string, who?: string) => ({
  path: `/admin/${route.params.tenant_slug}/bookings`,
  query: { came: way, when: 'all', madeFrom: data.value?.from, madeTo: data.value?.to, ...(who ? { assistant: who } : {}) }
})
const none = computed(() => !!data.value && !data.value.made.bookings && !data.value.sent.bookings)
</script>

<template>
  <UCard v-if="data || error" class="shrink-0" :ui="{ body: 'p-4 sm:p-5' }">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div class="flex items-center gap-2">
        <UIcon name="i-lucide-bot" class="size-5 text-primary" />
        <h2 class="text-sm font-semibold text-highlighted">
          From AI assistants
        </h2>
      </div>
      <UButton v-if="sysAdmin" to="/admin/82brands/system/ai-traffic" variant="link" color="neutral" size="xs" trailing-icon="i-lucide-arrow-right" label="Visits and API calls" />
    </div>
    <p v-if="error" class="mt-2 text-sm text-error">
      Could not load what assistants brought: {{ error.statusMessage || error.message }}
    </p>
    <p v-else-if="none" class="mt-2 text-sm text-muted">
      No bookings from AI assistants in these dates. Assistants like ChatGPT and Claude can find and book your days through the site's public API.
    </p>
    <div v-else class="mt-3 grid gap-4 sm:grid-cols-2">
      <div v-for="w in ways" :key="w.key">
        <p class="text-xs uppercase text-muted">
          {{ w.title }}
        </p>
        <p class="mt-1 flex flex-wrap items-baseline gap-x-2">
          <NuxtLink :to="bookingsLink(w.key)" class="text-2xl font-semibold text-highlighted tabular-nums hover:underline" :aria-label="`${w.way.bookings} ${w.title.toLowerCase()}: see them in Bookings`">{{ w.way.bookings }}</NuxtLink>
          <span class="text-sm text-muted">{{ w.way.bookings === 1 ? 'booking' : 'bookings' }} · {{ w.way.booked }} booked, worth {{ cedis(w.way.bookedPesewas) }}</span>
        </p>
        <p class="text-xs text-muted">
          {{ w.hint }}
        </p>
        <ul v-if="w.way.by.length" class="mt-2 space-y-1 text-sm">
          <li v-for="b in w.way.by.slice(0, 4)" :key="b.who" class="flex justify-between gap-3">
            <NuxtLink :to="bookingsLink(w.key, b.who)" class="hover:underline">{{ name(b.who) }}</NuxtLink>
            <span class="tabular-nums text-muted">{{ b.bookings }} · {{ b.booked }} booked · {{ cedis(b.bookedPesewas) }}</span>
          </li>
        </ul>
      </div>
    </div>
  </UCard>
</template>
