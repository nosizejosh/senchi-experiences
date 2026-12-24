<script setup lang="ts">
/**
 * Calendar (#145, D317): every stay by night, whoever sold it: this site,
 * Airbnb, Booking.com or another channel, dates not on sale, and nights sold
 * twice. A real table, so a stay's nights are cells that can be read out.
 * docs/manual/17-bookings.md#the-calendar
 */
import { clashWords, type ClashParty } from '../../../../shared/utils/channels'
import { spanWords, type StayCalendarCell } from '../../../../shared/utils/stayCalendar'

interface Answer {
  canEdit: boolean
  today: string
  from: string
  days: number
  stays: Array<{ id: string, name: string, partOf: string | null, supplier: string | null, rows: StayCalendarCell[][] }>
  clashes: Array<{ id: string, productId: string, onDate: string, parties: ClashParty[], handled: boolean }>
  channels: Array<{ id: string, productId: string, stay: string, name: string, lastReadAt: string | null, lastError: string | null, exportedAt: string | null }>
}

const route = useRoute()
const router = useRouter()
const toast = useToast()
const slug = computed(() => route.params.tenant_slug as string)
useHead({ title: 'Calendar' })

/** A real date: 31 February in the address would leave the page with nothing to show */
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v
/** The table's width in the template is the first column and this many nights of 2.75rem */
const DAYS = 28
const from = ref(isDay(route.query.from) ? route.query.from : undefined)
watch(from, v => router.replace({ query: v ? { from: v } : {} }))
const { data, error, status, refresh } = await useFetch<Answer>(() => `/api/host/${slug.value}/calendar`, { query: computed(() => ({ days: DAYS, ...(from.value ? { from: from.value } : {}) })) })

const plus = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const words = (iso: string, o: Intl.DateTimeFormatOptions) => formatDate(new Date(`${iso}T00:00:00Z`), { ...o, timeZone: 'UTC' })
const day = (iso: string) => words(iso, { weekday: 'short', day: 'numeric', month: 'short' })
const nights = computed(() => data.value ? Array.from({ length: data.value.days }, (_, i) => plus(data.value!.from, i)) : [])
/** Months over the days, each across its own nights */
const months = computed(() => {
  const out: Array<{ key: string, label: string, nights: number }> = []
  for (const n of nights.value) {
    const key = n.slice(0, 7)
    if (out.at(-1)?.key === key) out.at(-1)!.nights++
    else out.push({ key, label: words(n, { month: 'long', year: 'numeric' }), nights: 1 })
  }
  return out
})
const weekend = (iso: string) => [5, 6].includes(new Date(`${iso}T00:00:00Z`).getUTCDay())
const range = computed(() => data.value ? `${words(data.value.from, { day: 'numeric', month: 'short' })} to ${words(plus(data.value.from, data.value.days - 1), { day: 'numeric', month: 'short', year: 'numeric' })}` : '')
const go = (n: number) => { from.value = plus(data.value!.from, n) }
const jump = computed({ get: () => data.value?.from ?? '', set: (v: string) => { if (isDay(v)) from.value = v } })

const open = computed(() => data.value?.clashes.filter(c => !c.handled) ?? [])
/** Every party in the night is in the picture, so red goes on the nights, not on one of the two */
const twice = computed(() => new Set((data.value?.clashes ?? []).flatMap(c => c.parties.map(p => `${p.productId} ${c.onDate}`))))
const isTwice = (stay: string, c: StayCalendarCell) => Array.from({ length: c.nights }, (_, i) => plus(c.from, i)).some(d => twice.value.has(`${stay} ${d}`))
const stopped = computed(() => data.value?.channels.filter(c => c.lastError) ?? [])
const read = computed(() => data.value?.channels.map(c => c.lastReadAt).filter((x): x is string => !!x).sort()[0] ?? null)
const time = (iso: string) => formatDate(new Date(iso), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' })

const LOOK = {
  here: 'bg-primary text-inverted',
  paying: 'border border-dashed border-primary bg-default text-default',
  airbnb: 'bg-error/15 text-default ring ring-error/40',
  booking: 'bg-info/15 text-default ring ring-info/40',
  other: 'bg-success/15 text-default ring ring-success/40',
  closed: 'bg-elevated text-muted ring ring-accented'
} as const
const look = (c: StayCalendarCell) => LOOK[c.span!.via === 'here' ? (c.span!.paying ? 'paying' : 'here') : c.span!.kind === 'closed' ? 'closed' : c.span!.via]
const to = (stay: string, c: StayCalendarCell) => c.span!.code ? `/admin/${slug.value}/bookings/${c.span!.code}` : `/admin/${slug.value}/catalogue/products/${stay}#channels`
const STATE = { open: 'Open', closed: 'Not on sale', shared: 'Taken with a room sharing its space' } as const

const busy = ref('')
async function handled(id: string) {
  busy.value = id
  try {
    await $fetch(`/api/host/${slug.value}/clashes/${id}`, { method: 'PATCH' })
  }
  catch (e) {
    toast.add({ title: 'Not done', description: (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'Something went wrong. Try again.', color: 'error' })
  }
  finally {
    await refresh()
    busy.value = ''
  }
}
</script>

<template>
  <UDashboardPanel id="calendar">
    <template #header>
      <UDashboardNavbar title="Calendar">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <UButton :to="`/admin/${slug}/bookings`" icon="i-lucide-calendar-check" color="neutral" variant="ghost" label="Bookings" />
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" title="Could not load the calendar" :description="error.statusMessage || error.message" />
      <!-- One child of the panel's column: on its own, the scrolling table would be squeezed to fit the window (#437) -->
      <div v-else-if="data" class="relative space-y-4">
        <div v-if="open.length" class="space-y-2 rounded-lg border border-error p-3" role="alert">
          <h2 class="text-sm font-semibold">{{ open.length === 1 ? 'A night is sold twice' : `${open.length} nights are sold twice` }}</h2>
          <ul class="space-y-2 text-sm">
            <li v-for="c in open" :key="c.id" class="flex flex-wrap items-center justify-between gap-2">
              <span class="min-w-0"><button type="button" class="underline" @click="from = plus(c.onDate, -3)">{{ day(c.onDate) }}</button>: {{ clashWords(c.parties) }}</span>
              <UButton v-if="data.canEdit" size="xs" color="neutral" variant="outline" label="Dealt with" :loading="busy === c.id" @click="handled(c.id)" />
            </li>
          </ul>
        </div>
        <UAlert v-for="c in stopped" :key="c.id" color="warning" variant="subtle" :title="`${c.name} can't be read for ${c.stay}`" :description="c.lastError ?? ''" :actions="[{ label: 'Open the stay', to: `/admin/${slug}/catalogue/products/${c.productId}#channels`, color: 'neutral', variant: 'outline' }]" />

        <div class="flex flex-wrap items-center gap-2">
          <UButton icon="i-lucide-chevron-left" color="neutral" variant="outline" aria-label="Four weeks back" @click="go(-DAYS)" />
          <UButton label="Today" color="neutral" variant="outline" @click="from = undefined" />
          <UButton icon="i-lucide-chevron-right" color="neutral" variant="outline" aria-label="Four weeks on" @click="go(DAYS)" />
          <UInput v-model="jump" type="date" aria-label="First night shown" class="w-40" />
          <p class="text-sm font-medium" aria-live="polite">{{ range }}</p>
          <UIcon v-if="status === 'pending'" name="i-lucide-loader-circle" class="size-4 animate-spin text-muted" />
        </div>

        <p v-if="!data.stays.length" class="rounded-lg border border-default p-4 text-sm text-muted">No stays yet. Add one in Catalogue, priced by the night.</p>
        <div v-else class="relative overflow-x-auto rounded-lg border border-default" tabindex="0" role="region" :aria-label="`Stays by night, ${range}`">
          <table class="w-[85rem] table-fixed border-separate border-spacing-0 text-xs sm:w-[90rem]">
            <caption class="sr-only">Each row is a stay, each column a night. A stay with two parties on one night has a row for each.</caption>
            <colgroup>
              <col class="w-32 sm:w-52">
              <col v-for="n in nights" :key="n" class="w-11">
            </colgroup>
            <thead>
              <tr>
                <td class="sticky left-0 z-20 border-r border-default bg-default" />
                <th v-for="m in months" :key="m.key" :colspan="m.nights" scope="colgroup" class="border-r border-default px-1 pt-1 text-left font-medium"><span class="sticky left-34 sm:left-54">{{ m.label }}</span></th>
              </tr>
              <tr>
                <td class="sticky left-0 z-20 border-r border-b border-default bg-default" />
                <th v-for="n in nights" :key="n" scope="col" class="border-b border-default py-1 text-center font-normal" :class="[weekend(n) ? 'bg-elevated' : '', n === data.today ? 'font-bold text-primary' : 'text-muted']" :aria-current="n === data.today ? 'date' : undefined">
                  <span class="sr-only">{{ day(n) }}</span>
                  <span aria-hidden="true" class="block">{{ words(n, { weekday: 'narrow' }) }}</span>
                  <span aria-hidden="true" class="block tabular-nums">{{ Number(n.slice(8)) }}</span>
                </th>
              </tr>
            </thead>
            <tbody v-for="s in data.stays" :key="s.id">
              <tr v-for="(row, i) in s.rows" :key="i">
                <th v-if="i === 0" scope="rowgroup" :rowspan="s.rows.length" class="sticky left-0 z-10 border-r border-b border-default bg-default px-2 py-1 text-left align-middle font-medium">
                  <NuxtLink :to="`/admin/${slug}/catalogue/products/${s.id}`" class="line-clamp-2 hover:underline" :class="s.partOf ? 'pl-3' : ''">{{ s.name }}</NuxtLink>
                  <span v-if="s.supplier" class="line-clamp-1 font-normal text-muted">{{ s.supplier }}</span>
                </th>
                <td
                  v-for="c in row" :key="c.from" :colspan="c.nights" class="h-9 border-b border-default p-0.5"
                  :class="[!c.span && c.state === 'closed' ? 'bg-accented/60' : !c.span && weekend(c.from) ? 'bg-elevated/60' : '', !c.span && c.state === 'shared' ? 'bg-primary/10' : '']"
                >
                  <NuxtLink
                    v-if="c.span" :to="to(s.id, c)" :title="spanWords(c.span, day)" :aria-label="`${isTwice(s.id, c) ? 'Sold twice: ' : ''}${spanWords(c.span, day)}`"
                    class="flex h-8 items-center gap-1 overflow-hidden px-1.5 font-medium" :class="[look(c), c.before ? 'rounded-l-none' : 'rounded-l-md', c.after ? 'rounded-r-none' : 'rounded-r-md', isTwice(s.id, c) ? 'outline-2 -outline-offset-2 outline-error' : '']"
                  >
                    <UIcon v-if="isTwice(s.id, c)" name="i-lucide-triangle-alert" class="size-3.5 shrink-0" />
                    <span class="truncate">{{ c.span.label }}{{ c.span.rooms ? ` · ${c.span.rooms} rooms` : '' }}</span>
                  </NuxtLink>
                  <template v-else-if="c.state">
                    <span class="sr-only">{{ STATE[c.state] }}</span>
                    <span v-if="c.state === 'shared'" aria-hidden="true" :title="STATE.shared" class="block text-center text-muted">↕</span>
                  </template>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <ul class="flex flex-wrap gap-x-4 gap-y-2 text-xs" aria-label="What the colours mean">
          <li class="flex items-center gap-1.5"><span class="h-4 w-6 rounded" :class="LOOK.here" /> Booked here</li>
          <li class="flex items-center gap-1.5"><span class="h-4 w-6 rounded" :class="LOOK.paying" /> Held until they pay</li>
          <li class="flex items-center gap-1.5"><span class="h-4 w-6 rounded" :class="LOOK.airbnb" /> Airbnb</li>
          <li class="flex items-center gap-1.5"><span class="h-4 w-6 rounded" :class="LOOK.booking" /> Booking.com, booked or closed</li>
          <li class="flex items-center gap-1.5"><span class="h-4 w-6 rounded" :class="LOOK.other" /> Another channel</li>
          <li class="flex items-center gap-1.5"><span class="h-4 w-6 rounded" :class="LOOK.closed" /> Closed by hand on Airbnb</li>
          <li class="flex items-center gap-1.5"><span class="h-4 w-6 rounded bg-accented/60" /> Not on sale</li>
          <li class="flex items-center gap-1.5"><span class="flex h-4 w-6 items-center justify-center rounded bg-primary/10" aria-hidden="true">↕</span> Taken with a room sharing its space</li>
        </ul>
        <p class="text-xs text-muted">
          {{ data.channels.length ? `Channels were last read ${read ? time(read) : 'never'} or since. ` : 'No channel is connected. ' }}
          Connect Airbnb, Booking.com and others on each stay's page in Catalogue. A guest's details for a booking made there are on the channel.
        </p>
      </div>
    </template>
  </UDashboardPanel>
</template>
