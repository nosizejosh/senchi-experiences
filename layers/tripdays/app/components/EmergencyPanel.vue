<script setup lang="ts">
/** The numbers to ring and the hospital nearest a stop (#1113, D476): first in anything medical, and drawn from what is on the page already, so a weak signal can't hold it back */
import { farWords } from '../../../booking/shared/utils/liveDay'
import { directionsTo } from '../../shared/utils/incidentView'
import { rungWords, type EmergencyNumber, type Near } from '../../shared/utils/runbooks'

const props = defineProps<{ numbers: EmergencyNumber[], near: Near[], today: string, numberDays: number, hospitalKm: number }>()
const rung = (on: string | null) => rungWords(on, props.today, props.numberDays)
/** The nearest is only that when it is near: 80 km away it isn't who to drive to first */
const close = computed(() => props.near.filter(n => n.metres != null && n.metres <= props.hospitalKm * 1000))
const shown = computed(() => close.value.length ? close.value.slice(0, 2) : props.near.slice(0, 2))
</script>

<template>
  <section class="flex flex-col gap-3 rounded-xl border-2 border-error p-4" aria-label="Emergency numbers">
    <h2 class="text-lg font-bold text-highlighted">Ring for help first</h2>
    <div class="grid grid-cols-2 gap-2">
      <UButton v-for="n in numbers" :key="n.name" :to="`tel:${n.number}`" external size="xl" color="error" :variant="n === numbers[0] ? 'solid' : 'outline'" block :class="n === numbers[0] ? 'col-span-2' : ''">
        <span class="flex flex-col items-center"><b>{{ n.name }}: {{ n.number }}</b><span class="text-xs font-normal">{{ rung(n.rungOn).words }}{{ n.rungOn && rung(n.rungOn).old ? ': check it' : '' }}</span></span>
      </UButton>
    </div>
    <div>
      <h3 class="font-semibold">{{ close.length ? 'Nearest hospital' : 'Hospitals' }}</h3>
      <p v-if="!close.length" class="text-sm font-medium text-error">{{ near.some(n => n.metres != null) ? 'None we know of is near this stop. Ask 112 for the nearest.' : 'We don\'t know how far these are from here. Ask 112 for the nearest.' }}</p>
      <ul class="divide-y divide-default">
        <li v-for="n in shown" :key="n.hospital.name" class="flex flex-col gap-2 py-2">
          <div><b>{{ n.hospital.name }}</b><template v-if="n.metres != null"> · {{ farWords(n.metres) }} in a straight line</template><span class="block text-sm text-muted">{{ n.hospital.address }}</span></div>
          <div class="flex flex-wrap gap-2">
            <UButton :to="directionsTo(n.hospital)" target="_blank" external color="neutral" variant="outline" icon="i-lucide-navigation" label="Directions" />
            <UButton v-if="n.hospital.number" :to="`tel:${n.hospital.number}`" external color="neutral" variant="outline" icon="i-lucide-phone" :label="n.hospital.number" />
            <span class="self-center text-sm" :class="rung(n.hospital.rungOn).old ? 'font-medium text-warning' : 'text-muted'">{{ n.hospital.number ? rung(n.hospital.rungOn).words : 'No number yet' }}</span>
          </div>
        </li>
      </ul>
    </div>
  </section>
</template>
