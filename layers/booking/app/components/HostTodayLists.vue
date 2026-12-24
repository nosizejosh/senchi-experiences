<script setup lang="ts">
/**
 * Today's lists on a host's Home (#45, D104): what needs action, soonest
 * first, late items in red. Every row opens its booking. Looks again every
 * minute. docs/manual/17-bookings.md
 */
import type { Today, TodayItem } from '../../shared/utils/staff'

const route = useRoute()
const slug = computed(() => route.params.tenant_slug as string)
const { data, error, refresh, status } = await useFetch<Today>(() => `/api/host/${slug.value}/today`)

// Clocks move: look again every minute while the page is open
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => { timer = setInterval(() => refresh(), 60_000) })
onBeforeUnmount(() => clearInterval(timer))

const sections = computed(() => {
  const t = data.value
  if (!t) return []
  return [
    // Only while someone waits (#61, D303): WhatsApp off, the page is as it was
    ...(t.chats?.length ? [{ key: 'chats', title: 'Waiting on WhatsApp', icon: 'i-simple-icons-whatsapp', empty: '', items: t.chats }] : []),
    { key: 'partners', title: 'Waiting on a partner', icon: 'i-lucide-hourglass', empty: 'No stop is waiting for a partner.', items: t.partners },
    { key: 'quoteRequests', title: 'Quote requests', icon: 'i-lucide-file-question', empty: 'No one is waiting for a quote.', items: t.quoteRequests },
    { key: 'quotesOut', title: 'Quotes out', icon: 'i-lucide-file-signature', empty: 'No quote is waiting to be paid.', items: t.quotesOut },
    { key: 'balances', title: 'Balances due this week', icon: 'i-lucide-wallet', empty: 'No balance falls due this week.', items: t.balances },
    { key: 'holds', title: 'Paying now', icon: 'i-lucide-timer', empty: 'No one is at checkout.', items: t.holds },
    { key: 'trips', title: 'Today and tomorrow', icon: 'i-lucide-calendar-days', empty: 'No trips today or tomorrow.', items: t.trips }
  ] as Array<{ key: string, title: string, icon: string, empty: string, items: TodayItem[] }>
})
</script>

<template>
  <section aria-labelledby="needs-doing">
    <div class="mb-2 flex items-center gap-2">
      <h2 id="needs-doing" class="text-sm font-semibold text-highlighted">
        Needs doing
      </h2>
      <UButton icon="i-lucide-refresh-cw" color="neutral" variant="ghost" size="xs" aria-label="Refresh" :loading="status === 'pending'" @click="() => refresh()" />
    </div>
      <UAlert v-if="error" color="error" variant="subtle" title="Could not load what needs doing" :description="error.statusMessage || error.message" class="mb-4" />
      <template v-else-if="data">
        <p class="mb-4 text-sm" :class="data.late ? 'text-error font-medium' : 'text-muted'">
          {{ data.late ? `${data.late} ${data.late === 1 ? 'thing is' : 'things are'} late.` : 'Nothing is late.' }}
          <NuxtLink :to="`/admin/${slug}/bookings`" class="ml-1 text-primary underline">All bookings</NuxtLink>
        </p>
        <div class="grid gap-4 lg:grid-cols-2">
          <UCard v-for="s in sections" :key="s.key" :ui="{ body: 'p-0 sm:p-0' }">
            <template #header>
              <div class="flex items-center gap-2">
                <UIcon :name="s.icon" class="size-5 text-muted" />
                <h3 class="font-semibold text-highlighted">{{ s.title }}</h3>
                <UBadge v-if="s.items.length" color="neutral" variant="subtle" size="sm">{{ s.items.length }}</UBadge>
              </div>
            </template>
            <p v-if="!s.items.length" class="px-4 py-3 text-sm text-muted">{{ s.empty }}</p>
            <ul v-else class="divide-y divide-default">
              <li v-for="i in s.items" :key="`${i.code}-${i.title}`">
                <NuxtLink :to="s.key === 'chats' ? `/admin/${slug}/inbox?chat=${i.code}` : `/admin/${slug}/bookings/${i.code}`" class="flex items-start gap-3 px-4 py-3 hover:bg-elevated" :class="i.late ? 'bg-error/5' : ''">
                  <UIcon v-if="i.late" name="i-lucide-alarm-clock" class="mt-0.5 size-4 shrink-0 text-error" aria-label="Late" />
                  <div class="min-w-0">
                    <p class="font-medium" :class="i.late ? 'text-error' : 'text-highlighted'">{{ i.title }} <span v-if="s.key !== 'chats'" class="font-normal text-muted">{{ i.code }}</span></p>
                    <p class="text-sm" :class="i.late ? 'text-error' : 'text-muted'">{{ i.detail }}</p>
                  </div>
                </NuxtLink>
              </li>
            </ul>
          </UCard>
        </div>
      </template>
  </section>
</template>
