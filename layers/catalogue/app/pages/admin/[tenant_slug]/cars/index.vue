<script setup lang="ts">
/**
 * Your cars (#1118, D527): what guests can choose, drawn as a yard with a bay
 * a car, and every car on the list with what it needs next. Cards on a phone,
 * a table on a laptop. docs/manual/97-your-cars.md
 */
const slug = computed(() => String(useRoute().params.tenant_slug))
const { data, error } = await useFetch<FleetData>('/api/org/vehicles', { query: computed(() => ({ slug: slug.value })) })
const typeName = (key: string) => typeOf(data.value?.types ?? [], key).name
const now = (c: FleetCarData) => fleetCarNow(c, data.value!)
const to = (c: FleetCarData) => `/admin/${slug.value}/cars/${c.id}`
</script>

<template>
  <UDashboardPanel id="cars">
    <template #header>
      <UDashboardNavbar title="Your cars">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <HelpButton />
          <UButton v-if="data?.canEdit && data.cars.length" :to="`/admin/${slug}/cars/new`" icon="i-lucide-plus" label="Add a car" />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <UAlert v-if="error" :color="error.statusCode === 404 ? 'neutral' : 'error'" variant="subtle" :title="error.statusCode === 404 ? 'No cars here' : 'Could not load your cars'" :description="error.statusCode === 404 ? 'Only a host or a partner keeps a list of cars.' : 'Reload the page to try again.'" />
      <div v-else-if="data && !data.cars.length" class="flex max-w-xl flex-col items-start gap-4">
        <h1 class="text-xl font-semibold text-highlighted">
          Add your first car
        </h1>
        <p class="text-muted">
          Say what it is, what it costs, and add its insurance and roadworthy certificate. {{ data.ownYes ? 'It can go as soon as its papers are in.' : '82Brands checks the papers, then it can go.' }}
        </p>
        <UButton v-if="data.canEdit" :to="`/admin/${slug}/cars/new`" icon="i-lucide-plus" label="Add a car" size="lg" />
        <p v-else class="text-sm">
          Your owners and admins can add cars.
        </p>
      </div>
      <div v-else-if="data" class="flex flex-col gap-8">
        <section class="flex flex-col gap-3" aria-labelledby="yard">
          <div>
            <h2 id="yard" class="font-semibold text-highlighted">
              What guests can choose
            </h2>
            <p class="text-sm text-muted">
              Cars of the same type, seats and price are one choice. One off the road, or with a paper out of date, isn't offered.
            </p>
          </div>
          <FleetYard :choices="data.choices" :types="data.types" />
          <!-- Where the cars start, how far they go and fixed prices (#1121, D531) -->
          <NuxtLink :to="`/admin/${slug}/cars/trips`" class="flex min-h-16 items-center gap-3 rounded-xl border border-default bg-default p-4">
            <span class="min-w-0 flex-1"><b class="block text-highlighted">What a trip costs</b><span class="block text-sm text-muted">Where your cars start, how far they go, and fixed prices for routes.</span></span>
            <UIcon name="i-lucide-chevron-right" class="size-5 shrink-0 text-muted" />
          </NuxtLink>
        </section>

        <section class="flex flex-col gap-3" aria-labelledby="every-car">
          <div>
            <h2 id="every-car" class="font-semibold text-highlighted">
              Every car
            </h2>
            <p class="text-sm text-muted">
              Guests never see a number plate until the day of their trip.
            </p>
          </div>
          <ul class="flex flex-col overflow-hidden rounded-xl border border-default lg:hidden">
            <li v-for="c in data.cars" :key="c.id" class="border-t border-default first:border-t-0">
              <NuxtLink :to="to(c)" class="flex min-h-16 items-center gap-3 bg-default p-4">
                <span class="min-w-0 flex-1">
                  <b class="block text-highlighted">{{ c.plate }}</b>
                  <span class="block text-sm text-muted">{{ fleetCarName(c) }}, {{ c.seats }} seats</span>
                  <span class="block text-sm text-muted">{{ carPriceWords(c.price) }}</span>
                  <span v-if="c.asked" class="block text-sm text-warning">A change is waiting for 82Brands</span>
                  <span class="block text-sm font-semibold" :class="{ 'text-success': now(c).color === 'success', 'text-warning': now(c).color === 'warning', 'text-error': now(c).color === 'error', 'text-muted': now(c).color === 'neutral' }">{{ now(c).words }}</span>
                </span>
                <UIcon name="i-lucide-chevron-right" class="size-5 shrink-0 text-muted" />
              </NuxtLink>
            </li>
          </ul>
          <table class="hidden w-full border-separate border-spacing-0 overflow-hidden rounded-lg border border-accented text-sm lg:table">
            <thead>
              <tr class="bg-elevated text-left">
                <th scope="col" class="p-3 font-semibold">
                  Number plate
                </th>
                <th scope="col" class="p-3 font-semibold">
                  Car
                </th>
                <th scope="col" class="p-3 font-semibold">
                  Type
                </th>
                <th scope="col" class="p-3 text-right font-semibold">
                  Seats
                </th>
                <th scope="col" class="p-3 font-semibold">
                  Price
                </th>
                <th scope="col" class="p-3 font-semibold">
                  Now
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in data.cars" :key="c.id" class="align-top [&>*]:border-t [&>*]:border-default">
                <th scope="row" class="p-3 text-left">
                  <NuxtLink :to="to(c)" class="inline-block rounded border-2 border-inverted bg-default px-2 py-0.5 font-bold whitespace-nowrap text-highlighted hover:underline">{{ c.plate }}</NuxtLink>
                </th>
                <td class="p-3">
                  {{ fleetCarName(c) }}
                </td>
                <td class="p-3">
                  {{ typeName(c.type) }}
                </td>
                <td class="p-3 text-right tabular-nums">
                  {{ c.seats }}
                </td>
                <td class="p-3">
                  {{ carPriceWords(c.price) }}<span v-if="c.asked" class="block text-warning">A change is waiting for 82Brands</span>
                </td>
                <td class="p-3">
                  <UBadge :color="now(c).color" variant="subtle" :label="now(c).words" />
                </td>
              </tr>
            </tbody>
          </table>
        </section>
      </div>
    </template>
  </UDashboardPanel>
</template>
