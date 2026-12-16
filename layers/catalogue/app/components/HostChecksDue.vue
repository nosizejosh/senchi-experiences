<script setup lang="ts">
/**
 * Licences and checks on a host's Home (#136, D167): partner checks that ran
 * out or run out within 30 days, the products that need them (taken off sale
 * once one ran out) and how many booked stops fall after that day. Shown
 * only when there is something. docs/manual/09-catalogue.md
 */
interface Due {
  partnershipId: string
  partnerName: string
  kind: string
  label: string
  expiresOn: string
  status: 'expiring' | 'expired'
  products: { id: string, name: string, status: string }[]
  stopsAfter: number
}
const route = useRoute()
const slug = computed(() => route.params.tenant_slug as string)
const { data } = await useFetch<{ items: Due[] }>(() => `/api/host/${slug.value}/checks`, { default: () => ({ items: [] }) })
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
</script>

<template>
  <section v-if="data?.items.length" aria-labelledby="checks-due" class="mt-6">
    <UCard :ui="{ body: 'p-0 sm:p-0' }">
      <template #header>
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-shield-alert" class="size-5 text-muted" />
          <h2 id="checks-due" class="font-semibold text-highlighted">Licences and checks</h2>
          <UBadge color="neutral" variant="subtle" size="sm">{{ data.items.length }}</UBadge>
        </div>
      </template>
      <ul class="divide-y divide-default">
        <li v-for="i in data.items" :key="`${i.partnershipId}-${i.kind}`">
          <NuxtLink :to="`/admin/${slug}/catalogue/partners/${i.partnershipId}#checks`" class="flex items-start gap-3 px-4 py-3 hover:bg-elevated" :class="i.status === 'expired' ? 'bg-error/5' : ''">
            <UIcon :name="i.status === 'expired' ? 'i-lucide-alarm-clock' : 'i-lucide-calendar-clock'" class="mt-0.5 size-4 shrink-0" :class="i.status === 'expired' ? 'text-error' : 'text-warning'" />
            <div class="min-w-0">
              <p class="font-medium" :class="i.status === 'expired' ? 'text-error' : 'text-highlighted'">
                {{ i.partnerName }}: {{ i.label }} {{ i.status === 'expired' ? 'ran out' : 'runs out' }} {{ day(i.expiresOn) }}
              </p>
              <p class="text-sm text-muted">
                <template v-if="i.products.length">
                  {{ i.status === 'expired' ? 'Off sale until renewed' : 'Comes off sale once it runs out' }}: {{ i.products.map(p => p.name).join(', ') }}.
                </template>
                <template v-else>No product of yours needs it.</template>
                <template v-if="i.stopsAfter"> {{ i.stopsAfter }} booked stop{{ i.stopsAfter === 1 ? '' : 's' }} after that day: get the renewal before then.</template>
              </p>
            </div>
          </NuxtLink>
        </li>
      </ul>
    </UCard>
  </section>
</template>
