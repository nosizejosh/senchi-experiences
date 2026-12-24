<script setup lang="ts">
/**
 * One partner's time to answer (#677, D280): the host's window, or the
 * partner's own hours from its agreement. Saved as a business rule (D267):
 * the owner, two-step sign-in, a reason, the value read. Back office only.
 */
export interface PartnerAnswer { own: number | null, host: number, min: number, max: number, openHour: number, closeHour: number, nextMorningHour: number, canEdit: boolean, history: Array<{ id: string, at: string, by: string, reason: string, before: string, after: string }> }
const props = defineProps<{ slug: string, partnerId: string, answer: PartnerAnswer }>()
const emit = defineEmits<{ saved: [] }>()
const toast = useToast()

const own = ref(props.answer.own != null)
const hours = ref(props.answer.own ?? props.answer.host)
const reason = ref('')
const busy = ref(false)
watch(() => [props.answer.own, props.answer.host], () => { own.value = props.answer.own != null; hours.value = props.answer.own ?? props.answer.host })
const next = computed(() => own.value ? hours.value : null)
const changed = computed(() => next.value !== props.answer.own)
const words = (h: number) => `${h} ${h === 1 ? 'hour' : 'hours'}`
const clock = (h: number) => `${String(h).padStart(2, '0')}:00`

async function save() {
  busy.value = true
  try {
    await $fetch(`/api/host/${props.slug}/partners/${props.partnerId}/answer-hours`, { method: 'PUT', body: { hours: next.value, was: props.answer.own, reason: reason.value } })
    toast.add({ title: 'Time to answer saved', description: 'New asks follow it; earlier ones keep the time they were given.', color: 'success' })
    reason.value = ''
    emit('saved')
  }
  catch (caught) {
    toast.add({ title: 'Not saved', description: asApiError(caught).data?.message ?? asApiError(caught).data?.statusMessage ?? 'Something went wrong', color: 'error' })
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <UCard id="answer-hours">
    <template #header>
      <h2 class="font-semibold">Time to answer</h2>
      <p class="text-sm text-muted">How long this partner has to say yes or no to a stop a guest has paid for. No answer in time is a no, and the guest is refunded in full.</p>
    </template>
    <div class="space-y-4">
      <USwitch v-model="own" :disabled="!answer.canEdit" label="This partner has its own time to answer" :description="`Off: your booking rules' ${words(answer.host)}.`" />
      <UFormField v-if="own" label="Confirm requests within (hours)" :help="`${words(answer.min)} to ${words(answer.max)}`">
        <UInputNumber v-model="hours" :min="answer.min" :max="answer.max" :disabled="!answer.canEdit" />
      </UFormField>
      <p class="text-sm text-muted">Counted between {{ clock(answer.openHour) }} and {{ clock(answer.closeHour) }}. An ask made at night, or whose time would run past {{ clock(answer.closeHour) }}, is answered by {{ clock(answer.nextMorningHour) }} the next morning. Those hours come from <NuxtLink :to="`/admin/${slug}/settings/booking-rules`" class="text-primary hover:underline">Booking rules</NuxtLink>.</p>
      <template v-if="answer.canEdit && changed">
        <UFormField label="Why" help="Kept in the history"><UInput v-model="reason" maxlength="300" class="w-full" /></UFormField>
        <UButton label="Save time to answer" :disabled="reason.trim().length < 3" :loading="busy" @click="save" />
      </template>
      <p v-if="!answer.canEdit" class="text-sm text-muted">Only the owner can change it.</p>
      <details v-if="answer.history.length" class="text-sm">
        <summary class="cursor-pointer text-muted">History ({{ answer.history.length }})</summary>
        <ul class="mt-2 space-y-1 text-muted">
          <li v-for="h in answer.history" :key="h.id">{{ h.at.slice(0, 16).replace('T', ' ') }} · {{ h.by }} · {{ h.before }} → {{ h.after }} · “{{ h.reason }}”</li>
        </ul>
      </details>
    </div>
  </UCard>
</template>
