<script setup lang="ts">
/** What guests can choose from an owner's cars (#1118, D419, D527): a bay for each car, in the groups a guest picks from; a dotted one can't go today */
import { carPriceWords, typeOf, type FleetChoice, type VehicleType } from '../../shared/utils/fleet'

const props = defineProps<{ choices: FleetChoice[], types: VehicleType[] }>()
/** A row of them; the rest on a press, so a long list doesn't push the cars themselves off the screen */
const FIRST = 4
const all = ref(false)
const shown = computed(() => all.value || props.choices.length <= FIRST + 1 ? props.choices : props.choices.slice(0, FIRST))
const freeWords = (c: FleetChoice) => c.free === c.cars.length ? c.free === 1 ? 'It can go' : c.free === 2 ? 'Both can go' : `All ${c.free} can go` : c.free ? `${c.free} of ${c.cars.length} can go` : c.cars.length === 1 ? 'It can\'t go' : 'None can go'
</script>

<template>
  <div class="flex flex-col items-start gap-2">
  <ul class="grid w-full gap-px overflow-hidden rounded-xl bg-default sm:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))]">
    <li v-for="c in shown" :key="c.cars[0]" class="flex flex-col gap-2 bg-elevated p-4">
      <div>
        <h3 class="font-semibold text-highlighted">
          {{ typeOf(types, c.type).name }}, {{ c.seats }} {{ c.seats === 1 ? 'seat' : 'seats' }}
        </h3>
        <p class="text-sm text-muted">
          {{ carPriceWords(c.price) }}
        </p>
      </div>
      <div class="mt-auto flex flex-wrap">
        <span v-for="(ok, i) in c.goes" :key="c.cars[i]" class="flex h-12 items-end border-r-2 border-default px-2 pb-1 first:border-l-2"><FleetCarIcon :kind="typeOf(types, c.type).kind" :goes="ok" :height="22" /></span>
      </div>
      <p class="text-sm font-semibold">
        {{ freeWords(c) }}
      </p>
    </li>
  </ul>
    <UButton v-if="shown.length < choices.length || all" :label="all ? 'Show fewer' : `Show all ${choices.length}`" color="neutral" variant="ghost" :aria-expanded="all" @click="all = !all" />
  </div>
</template>
