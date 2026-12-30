<script setup lang="ts">
/** One trip on the board (#1112): what it needs, its stops in order, what is left to pay, and the guest's number, opened by itself */
import { formatCedis } from '../../../catalogue/shared/utils/money'
import { fetchProblem } from '../../../booking/shared/utils/staff'
import { NEED_WORDS, tripNeeds, type Board, type BoardTrip } from '../../shared/utils/tripBoard'

const props = defineProps<{ trip: BoardTrip, /** A sys-admin, who can open the host's booking */ staff: boolean, detailsBy: number, board: Board }>()
const emit = defineEmits<{ changed: [], take: [id: string] }>()
const toast = useToast()
const needs = computed(() => tripNeeds(props.trip))
const people = computed(() => `${props.trip.guests} ${props.trip.guests === 1 ? 'guest' : 'guests'}`)

const contact = ref<{ name: string, phone: string | null, email: string | null } | null>(null)
const opening = ref(false)
async function open() {
  opening.value = true
  try { contact.value = await $fetch(`/api/trip-days/bookings/${props.trip.code}/contact`) }
  catch (e) { toast.add({ title: 'Not opened', description: fetchProblem(e).message, color: 'error' }) }
  opening.value = false
}
</script>

<template>
  <article class="flex flex-col gap-3 rounded-xl border bg-elevated/40 p-4" :class="needs.some(n => n !== 'money') ? 'border-warning' : 'border-default'" :aria-label="`${trip.occasion}, ${trip.code}`">
    <header class="flex flex-wrap items-start justify-between gap-2">
      <div class="min-w-0">
        <h2 class="font-semibold text-highlighted">{{ trip.lead }}'s {{ trip.occasion }}</h2>
        <p class="text-sm text-muted">
          <ULink v-if="staff" :to="`/admin/${trip.hostSlug}/bookings/${trip.code}`" class="font-medium text-primary">{{ trip.code }}</ULink><template v-else>{{ trip.code }}</template>
          · {{ people }} · {{ trip.host }}
        </p>
        <p v-if="trip.calm" class="text-sm font-medium">A funeral: keep every word quiet.</p>
        <p v-if="trip.surprise" class="text-sm font-bold text-error">A surprise: speak only to whoever booked.</p>
      </div>
      <UButton v-if="!contact" size="sm" icon="i-lucide-phone" color="neutral" variant="outline" :label="`Ring ${trip.lead}`" :loading="opening" @click="open" />
      <div v-else class="text-sm sm:text-right">
        <span class="block font-medium">{{ contact.name }}</span>
        <ULink v-if="contact.phone" :to="`tel:${contact.phone}`" class="font-bold text-primary">{{ contact.phone }}</ULink>
        <ULink v-else-if="contact.email" :to="`mailto:${contact.email}`" class="font-bold text-primary">{{ contact.email }}</ULink>
      </div>
    </header>
    <ul v-if="needs.length" class="flex flex-wrap gap-2" aria-label="What it needs">
      <li v-for="n in needs" :key="n"><UBadge :color="n === 'money' ? 'neutral' : n === 'call' || n === 'trouble' ? 'error' : 'warning'" variant="subtle" :label="n === 'money' ? `${formatCedis(trip.leftPesewas)} left to pay` : NEED_WORDS[n]" /></li>
    </ul>
    <p v-else-if="!trip.over" class="text-sm text-muted">All confirmed, and paid.</p>
    <p v-if="trip.leftPesewas > 0 && trip.onCredit" class="text-sm text-muted">{{ formatCedis(trip.leftPesewas) }} on the company's credit.</p>
    <ol class="flex flex-col divide-y divide-default">
      <TripDayStop v-for="s in trip.stops" :key="s.lineId" :stop="s" :over="trip.over" :details-by="detailsBy" :board="board" @changed="emit('changed')" @take="(id: string) => emit('take', id)" />
    </ol>
  </article>
</template>
