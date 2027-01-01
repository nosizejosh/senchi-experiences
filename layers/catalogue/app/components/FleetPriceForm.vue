<script setup lang="ts">
/**
 * The one way a car is priced (#1118, D528): choose it, and only its form
 * shows. Under it, what the owner would be paid for a few trips. The server
 * checks the same things.
 */
import { areaNames, DRIVER_CHOICES, fuelWords, paidFor, PRICE_MODES, priceOf, type CountryAreas, type PriceDraft } from '../../shared/utils/fleet'

const props = withDefaults(defineProps<{ areas: CountryAreas, dayFuel: string, what?: string, problem?: string, disabled?: boolean }>(), { what: 'this car', problem: undefined, disabled: false })
const draft = defineModel<PriceDraft>({ required: true })
const areaItems = computed(() => [
  ...(props.areas.cities.length ? [[{ type: 'label' as const, label: 'Cities' }, ...props.areas.cities]] : []),
  // A region with a city's name is the same answer twice
  ...(props.areas.regions.length ? [[{ type: 'label' as const, label: 'Regions' }, ...props.areas.regions.filter(r => !props.areas.cities.includes(r))]] : [])
])
const price = computed(() => priceOf(draft.value))
/** Only once what is typed makes a price: never a sum of half a form */
const paid = computed(() => carPriceProblem(price.value, { ...props.areas, cities: [...areaNames(props.areas), draft.value.area] }) ? [] : paidFor(price.value))
</script>

<template>
  <fieldset :disabled="disabled" class="flex min-w-0 flex-col gap-4">
    <UFormField :label="`How do you price ${what}?`">
      <USelect v-model="draft.mode" :items="PRICE_MODES" :disabled="disabled" size="lg" class="w-full" />
    </UFormField>
    <template v-if="draft.mode === 'day'">
      <UFormField label="Which area?" help="A day inside it has one price, a day outside it another.">
        <USelect v-model="draft.area" :items="areaItems" :disabled="disabled" placeholder="Choose an area" size="lg" class="w-full" />
      </UFormField>
      <div class="grid grid-cols-2 items-end gap-3">
        <UFormField :label="draft.area ? `A day in ${draft.area}` : 'A day inside it'">
          <UInput v-model="draft.inside" inputmode="decimal" autocomplete="off" size="lg" class="w-full" :ui="{ base: 'ps-13' }"><template #leading><span class="text-sm text-muted">GH₵</span></template></UInput>
        </UFormField>
        <UFormField label="A day outside it">
          <UInput v-model="draft.outside" inputmode="decimal" autocomplete="off" size="lg" class="w-full" :ui="{ base: 'ps-13' }"><template #leading><span class="text-sm text-muted">GH₵</span></template></UInput>
        </UFormField>
      </div>
      <p class="-mt-2 text-sm text-muted">
        Leave one empty if it doesn't go there.
      </p>
      <UFormField>
        <URadioGroup v-model="draft.driver" legend="Does it come with a driver?" :items="DRIVER_CHOICES" :disabled="disabled" orientation="horizontal" variant="table" size="lg" :ui="{ fieldset: 'w-full', item: 'flex-1' }" />
      </UFormField>
      <UFormField v-if="draft.driver === 'optional'" label="A driver adds, a day">
        <UInput v-model="draft.driverAdds" inputmode="decimal" autocomplete="off" size="lg" class="w-full" :ui="{ base: 'ps-13' }"><template #leading><span class="text-sm text-muted">GH₵</span></template></UInput>
      </UFormField>
    </template>
    <div v-else class="grid grid-cols-2 items-end gap-3">
      <UFormField v-if="draft.mode === 'meter'" label="The meter starts at">
        <UInput v-model="draft.start" inputmode="decimal" autocomplete="off" size="lg" class="w-full" :ui="{ base: 'ps-13' }"><template #leading><span class="text-sm text-muted">GH₵</span></template></UInput>
      </UFormField>
      <UFormField v-if="draft.mode === 'meter'" label="Then, a kilometre">
        <UInput v-model="draft.meterKm" inputmode="decimal" autocomplete="off" size="lg" class="w-full" :ui="{ base: 'ps-13' }"><template #leading><span class="text-sm text-muted">GH₵</span></template></UInput>
      </UFormField>
      <UFormField v-if="draft.mode === 'km'" label="A kilometre">
        <UInput v-model="draft.km" inputmode="decimal" autocomplete="off" size="lg" class="w-full" :ui="{ base: 'ps-13' }"><template #leading><span class="text-sm text-muted">GH₵</span></template></UInput>
      </UFormField>
      <UFormField v-if="draft.mode === 'km'" label="Least for a trip">
        <UInput v-model="draft.least" inputmode="decimal" autocomplete="off" size="lg" class="w-full" :ui="{ base: 'ps-13' }"><template #leading><span class="text-sm text-muted">GH₵</span></template></UInput>
      </UFormField>
    </div>
    <!-- For a guest it brings back (#1121, D531) -->
    <UFormField v-if="draft.mode !== 'day'" label="An hour of waiting" help="For a guest who asks the car to wait and bring them back. Leave it empty if it doesn't wait.">
      <UInput v-model="draft.wait" inputmode="decimal" autocomplete="off" size="lg" class="w-full" :ui="{ base: 'ps-13' }"><template #leading><span class="text-sm text-muted">GH₵</span></template></UInput>
    </UFormField>
    <p class="text-sm text-muted">
      <template v-if="draft.mode === 'km'">We measure the trip on the map. Always with a driver. </template>
      <template v-else-if="draft.mode === 'meter'">We work out the meter's price from the map, and the guest pays it before the trip. Always with a driver. </template>
      {{ fuelWords(price, { dayFuel }) }}
    </p>
    <p v-if="problem" class="text-sm text-error" role="alert">
      {{ problem }}
    </p>
    <section v-if="paid.length" class="rounded-xl bg-elevated p-4" aria-label="What you'd be paid">
      <h3 class="font-semibold text-highlighted">
        What you'd be paid
      </h3>
      <dl class="mt-1.5 text-sm">
        <div v-for="p in paid" :key="p.words" class="flex justify-between gap-3 py-0.5">
          <dt>{{ p.words }}</dt><dd class="font-semibold whitespace-nowrap">
            {{ formatCedis(p.pesewas) }}
          </dd>
        </div>
      </dl>
      <p v-if="draft.mode !== 'day'" class="mt-1.5 text-sm text-muted">
        Empty kilometres come on top, as What a trip costs says.
      </p>
    </section>
  </fieldset>
</template>
