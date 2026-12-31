<script setup lang="ts">
/** One campaign that is running (#1097): its figures, how long it has been over, its ad set at Meta, and ending it */
import type { ChannelCostPage } from '../../server/utils/channelCost'

const props = defineProps<{ c: ChannelCostPage['running'][number], page: ChannelCostPage }>()
const emit = defineEmits<{ changed: [said: string] }>()
const doing = ref<'end' | 'ad-set' | null>(null)
const endedOn = ref(props.page.today)
const adSetId = ref('')
const busy = ref(false)
const problem = ref('')
const day = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const overWords = computed(() => !props.c.over ? null
  : props.c.over >= props.page.days ? `Over for ${props.page.days} ${props.page.days === 1 ? 'day' : 'days'} or more in a row: rule R8 is crossed.`
    : `Over for ${props.c.over} ${props.c.over === 1 ? 'day' : 'days'} in a row. At ${props.page.days}, rule R8 is crossed.`)
const metaWords = computed(() => {
  if (!props.c.adSetId) return 'No ad set at Meta: its spend is typed, and only a person can pause it.'
  if (!props.page.meta.connected) return `Ad set ${props.c.adSetId}. Meta isn't connected, so its spend is typed.`
  return `Ad set ${props.c.adSetId}. ${props.c.readAt ? `Meta last asked ${props.c.readAt.slice(0, 16).replace('T', ' ')}.` : 'Its spend is read tomorrow morning.'}`
})

async function send(work: () => Promise<unknown>, said: string) {
  if (busy.value) return
  busy.value = true
  problem.value = ''
  try {
    await work()
    doing.value = null
    emit('changed', said)
  }
  catch (e) { problem.value = asApiError(e)?.data?.statusMessage ?? 'That didn\'t save. Try again.' }
  finally { busy.value = false }
}
const end = () => send(() => $fetch(`/api/admin/channel-cost/campaigns/${props.c.id}/end`, { method: 'POST', body: { endedOn: endedOn.value } }), `${props.c.campaign} is logged as ended. This stops nothing where it runs.`)
const name = () => send(() => $fetch(`/api/admin/channel-cost/campaigns/${props.c.id}`, { method: 'PATCH', body: { adSetId: adSetId.value } }), 'Saved. Its spend is read tomorrow morning, or press Read Meta now.')
</script>

<template>
  <li class="space-y-3 p-4" :data-campaign="c.campaign">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div class="min-w-0">
        <h3 class="break-words font-medium text-highlighted">{{ c.campaign }} on {{ c.channel }}</h3>
        <p class="text-sm text-muted">For {{ c.product }} · since {{ day(c.startedOn) }} · logged by {{ c.by }} with {{ c.ratings }} ratings</p>
      </div>
      <ChannelCostState :state="c.state" />
    </div>
    <ChannelCostFigures :cost="c" :max-percent="page.maxPercent" :least-bookings="page.leastBookings" />
    <p v-if="overWords" class="text-sm font-medium text-error" data-over>{{ overWords }}</p>
    <p class="text-sm text-muted">{{ metaWords }}</p>
    <p v-if="c.readProblem" class="text-sm text-error">{{ c.readProblem }}</p>
    <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>

    <form v-if="doing === 'end'" class="flex flex-wrap items-end gap-2" @submit.prevent="end">
      <UFormField label="The last day it ran"><UInput v-model="endedOn" type="date" :min="c.startedOn" :max="page.today" required /></UFormField>
      <UButton type="submit" label="End it" :loading="busy" /><UButton label="Back" color="neutral" variant="ghost" @click="doing = null" />
    </form>
    <form v-else-if="doing === 'ad-set'" class="space-y-2" @submit.prevent="name">
      <ChannelCostAdSets v-model="adSetId" />
      <div class="flex gap-2"><UButton type="submit" label="Save" :loading="busy" :disabled="!adSetId" /><UButton label="Back" color="neutral" variant="ghost" @click="doing = null" /></div>
    </form>
    <div v-else class="flex flex-wrap gap-2">
      <UButton size="sm" label="It ended" color="neutral" variant="outline" :aria-label="`${c.campaign} on ${c.channel} ended`" @click="doing = 'end'" />
      <UButton v-if="page.meta.connected && !c.adSetId" size="sm" label="Name its ad set" color="neutral" variant="outline" :aria-label="`Name the ad set of ${c.campaign} on ${c.channel}`" @click="doing = 'ad-set'" />
    </div>
  </li>
</template>
