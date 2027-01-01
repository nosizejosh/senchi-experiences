<script setup lang="ts">
/** One stop on the board (#1112): who runs it and whether they said yes, its weather, its driver, and what whoever is on duty can do about it */
import { answerBy } from '../../../booking/shared/utils/partnerPortal'
import { formatCedis } from '../../../catalogue/shared/utils/money'
import { fetchProblem } from '../../../booking/shared/utils/staff'
import { ruleClockWords } from '../../../shared/shared/utils/ruleSettings'
import { stopAnswerWords, boardDay, callWords, weatherLine, type Board, type BoardStop } from '../../shared/utils/tripBoard'

const props = defineProps<{ stop: BoardStop, /** Yesterday's: only what went wrong is left to do */ over?: boolean, detailsBy: number, board: Board }>()
const wrong = ref(false)
const emit = defineEmits<{ changed: [], take: [id: string] }>()
const toast = useToast()
const busy = ref('')
const base = computed(() => `/api/trip-days/stops/${props.stop.lineId}`)
async function act(name: string, done: string | null, run: () => Promise<unknown>) {
  busy.value = name
  try {
    const r = await run() as { result?: string } | undefined
    toast.add({ title: r?.result ?? done ?? 'Done', color: 'success' })
    emit('changed')
  }
  catch (e) { toast.add({ title: 'Not done', description: fetchProblem(e).message, color: 'error' }) }
  busy.value = ''
}
const ask = (what: 'partner' | 'driver') => act('ask', null, () => $fetch(`${base.value}/ask`, { method: 'POST', body: { what } }))
const told = () => act('told', 'Kept: the guest has it.', () => $fetch(`${base.value}/driver-told`, { method: 'POST', body: { version: props.stop.driver!.version } }))

interface StandIn { productId: string, product: string, name: string, partner: string, phone: string | null, time: string | null, testedOn: string, pricePesewas: number | null }
const others = ref<StandIn[] | null>(null)
async function lookForOthers() {
  busy.value = 'others'
  try { others.value = (await $fetch<{ standIns: StandIn[] }>(`${base.value}/stand-ins`)).standIns }
  catch (e) { toast.add({ title: 'Not found', description: fetchProblem(e).message, color: 'error' }) }
  busy.value = ''
}

const editing = ref(false)
const draft = ref({ name: '', phone: '', car: '' })
function edit() {
  const d = props.stop.driver
  draft.value = { name: d?.name ?? '', phone: d?.phone ?? '', car: d?.car ?? '' }
  editing.value = true
}
async function save() {
  await act('driver', 'Saved. The guest is sent it two hours before the pick-up.', async () => {
    await $fetch(`${base.value}/driver`, { method: 'PUT', body: draft.value })
    editing.value = false
  })
}
</script>

<template>
  <li class="flex flex-col gap-1.5 py-3">
    <div class="flex items-start justify-between gap-3">
      <b class="min-w-0 break-words">{{ stop.time ? `${stop.time} · ` : '' }}{{ stop.label }}</b>
      <UBadge class="shrink-0" :color="stop.answer === 'yes' ? 'success' : 'warning'" variant="subtle" :label="stopAnswerWords(stop)" />
    </div>
    <p class="text-sm text-muted">
      {{ stop.runBy }}<template v-if="stop.phone"> · <ULink :to="`tel:${stop.phone}`" class="font-medium text-primary">{{ stop.phone }}</ULink></template><template v-if="stop.place"> · {{ stop.place }}</template>
    </p>
    <p v-if="stop.staying" class="text-sm text-muted">Staying until {{ boardDay(stop.staying) }}</p>
    <p v-if="stop.answer === 'waiting' && !over" class="text-sm font-medium text-warning">Answer due {{ stop.dueAt ? `by ${answerBy(stop.dueAt)}` : 'soon' }}: no answer by then cancels and refunds the whole booking.</p>
    <p v-if="stop.tapped" class="text-sm font-medium">{{ stop.tapped }}</p>
    <p v-if="stop.weather" class="text-sm" :class="stop.weather.over ? 'font-medium text-warning' : 'text-muted'">{{ weatherLine(stop.weather) }}{{ stop.weather.over ? ': over this stop\'s line' : '' }}</p>
    <template v-if="stop.transfer">
      <p v-if="stop.driver" class="text-sm">
        <b>{{ stop.driver.name }}</b> · <ULink :to="`tel:${stop.driver.phone}`" class="font-medium text-primary">{{ stop.driver.phone }}</ULink> · {{ stop.driver.car }}
        <span class="block" :class="stop.driver.withGuest || stop.driver.goesAt ? 'text-muted' : 'font-medium text-warning'">{{ !stop.driver.withGuest && stop.driver.goesAt ? `The guest is sent it at ${stop.driver.goesAt}` : stop.driver.withGuest ? stop.driver.byHand ? 'The guest was told by phone' : 'The guest has it' : 'The guest hasn\'t this yet' }}</span>
      </p>
      <p v-else-if="!over" class="text-sm font-medium text-warning">No driver yet: due by {{ ruleClockWords(detailsBy) }} on the day</p>
    </template>
    <p v-if="stop.call" class="text-sm font-medium" :class="stop.call.status === 'taken' ? '' : 'text-error'">{{ callWords(stop.call) }}</p>
    <div class="flex flex-wrap gap-2 pt-1">
      <UButton v-if="stop.call && stop.call.status !== 'taken'" size="sm" label="I've got it" icon="i-lucide-hand" @click="emit('take', stop.call.id)" />
      <UButton v-if="stop.answer === 'waiting' && !over" size="sm" color="neutral" variant="outline" icon="i-lucide-send" label="Ask again" :loading="busy === 'ask'" @click="ask('partner')" />
      <UButton v-if="stop.transfer && stop.answer === 'yes' && !over" size="sm" color="neutral" variant="outline" icon="i-lucide-car" :label="stop.driver ? 'Change the driver' : 'Add the driver'" @click="edit" />
      <UButton v-if="stop.transfer && stop.answer === 'yes' && !stop.driver && !over" size="sm" color="neutral" variant="outline" icon="i-lucide-send" label="Ask who is driving" :loading="busy === 'ask'" @click="ask('driver')" />
      <UButton v-if="stop.driver && !stop.driver.withGuest && !stop.driver.goesAt && !over" size="sm" color="neutral" variant="outline" icon="i-lucide-phone-call" label="I told the guest" :loading="busy === 'told'" @click="told" />
      <UButton v-if="!stop.own && !others && !over" size="sm" color="neutral" variant="ghost" icon="i-lucide-replace" label="Who could stand in" :loading="busy === 'others'" @click="lookForOthers" />
      <UButton size="sm" color="error" variant="outline" icon="i-lucide-siren" label="Something's wrong" @click="wrong = true" />
    </div>
    <div v-if="others" class="rounded-lg border border-default p-3 text-sm">
      <p v-if="!others.length" class="text-muted">Nobody we've tried in person has room for this group that day.</p>
      <ul v-else class="space-y-2" aria-label="Who could stand in">
        <li v-for="o in others" :key="o.productId">
          <b>{{ o.time ? `${o.time} · ` : '' }}{{ o.name }}</b>
          <span class="block text-muted">{{ o.partner }}<template v-if="o.phone"> · <ULink :to="`tel:${o.phone}`" class="font-medium text-primary">{{ o.phone }}</ULink></template><template v-if="o.pricePesewas"> · {{ formatCedis(o.pricePesewas) }}</template></span>
        </li>
      </ul>
      <p v-if="others.length" class="pt-2 text-muted">They have room now; nothing is held. Ring first.</p>
    </div>
    <TripTrouble v-model:open="wrong" :stop="stop" :board="board" @changed="emit('changed')" />
    <UModal v-model:open="editing" :title="stop.driver ? 'Change the driver' : 'Who is driving?'" description="The guest is sent the name, number and car two hours before the pick-up.">
      <template #body>
        <form :id="`driver-${stop.lineId}`" class="space-y-3" @submit.prevent="save">
          <DriverFields v-model="draft" />
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="editing = false" />
          <UButton type="submit" :form="`driver-${stop.lineId}`" label="Save" :loading="busy === 'driver'" />
        </div>
      </template>
    </UModal>
  </li>
</template>
