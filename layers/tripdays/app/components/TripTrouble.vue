<script setup lang="ts">
/** Something's wrong (#1113, D476): one button for each kind of trouble at a stop. Medical shows its numbers before anything is asked or sent */
import { fetchProblem } from '../../../booking/shared/utils/staff'
import { distanceMetres } from '../../../booking/shared/utils/liveDay'
import { hospitalsNear, INCIDENT_KINDS, TROUBLE_WORDS, type IncidentKind } from '../../shared/utils/runbooks'
import type { Board, BoardStop } from '../../shared/utils/tripBoard'

const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{ stop: BoardStop, board: Board }>()
const emit = defineEmits<{ changed: [] }>()
const route = useRoute()
const kind = ref<IncidentKind | null>(null)
const busy = ref(false)
const problem = ref('')
const made = ref<string | null>(null)
/** Who has it already, when somebody reported it before; null while duty is called */
const has = ref<string | null>(null)
/** When we were told, on today's clock; empty is now */
const told = ref('')
watch(open, (is) => { if (is) { kind.value = null; problem.value = ''; made.value = null; told.value = '' } })
const near = computed(() => hospitalsNear(props.stop.at, props.board.emergency.hospitals, distanceMetres))
const at = (id: string) => `/admin/${route.params.tenant_slug}/trip-days/incidents/${id}`

async function report(mine: boolean) {
  busy.value = true
  problem.value = ''
  try {
    // Ghana is on UTC all year; a time later than now was yesterday's
    let when = told.value ? new Date(`${new Date().toISOString().slice(0, 10)}T${told.value}:00.000Z`) : null
    if (when && when.getTime() > Date.now()) when = new Date(when.getTime() - 86_400_000)
    const r = await $fetch<{ id: string, by: string | null }>('/api/trip-days/incidents', { method: 'POST', body: { line: props.stop.lineId, kind: kind.value, mine, ...(when ? { toldAt: when.toISOString() } : {}) } })
    made.value = r.id
    has.value = r.by
    emit('changed')
    if (kind.value !== 'medical' && mine) await navigateTo(at(r.id))
  }
  catch (e) {
    const p = fetchProblem(e)
    // No answer at all: a trip day is often somewhere without signal
    problem.value = p.status ? p.message : 'No signal, or no answer.'
  }
  busy.value = false
}
// Somebody hurt is written down by itself once there is signal again, this sheet open or closed
const online = useOnline()
watch(online, (is) => { if (is && kind.value === 'medical' && !made.value && !busy.value) void report(true) })
function choose(k: IncidentKind) {
  kind.value = k
  // The numbers are on the screen now; writing it down goes on behind them
  if (k === 'medical') void report(true)
}
</script>

<template>
  <USlideover v-model:open="open" title="Something's wrong" :description="`${stop.time ? `${stop.time} · ` : ''}${stop.label}`">
    <template #body>
      <div class="flex flex-col gap-4">
        <div v-if="!kind" class="flex flex-col gap-2">
          <button v-for="k in INCIDENT_KINDS" :key="k" type="button" class="flex items-center gap-3 rounded-xl border p-4 text-left hover:bg-elevated" :class="k === 'medical' ? 'border-2 border-error' : 'border-default'" @click="choose(k)">
            <UIcon :name="TROUBLE_WORDS[k].icon" class="size-6 shrink-0" :class="k === 'medical' ? 'text-error' : 'text-muted'" />
            <span><b class="block text-highlighted">{{ TROUBLE_WORDS[k].label }}</b><span class="text-sm text-muted">{{ TROUBLE_WORDS[k].says }}</span></span>
          </button>
        </div>
        <template v-else-if="kind === 'medical'">
          <EmergencyPanel :numbers="board.emergency.numbers" :near="near" :today="board.today" :number-days="board.numberDays" :hospital-km="board.hospitalKm" />
          <UButton v-if="made" size="lg" block label="Open the steps" trailing-icon="i-lucide-arrow-right" :to="at(made)" />
          <p v-else-if="busy" class="text-sm text-muted">Writing it down…</p>
          <UAlert v-if="problem" color="warning" variant="subtle" title="Not written down yet. Ring first, then try again." :description="problem" :actions="[{ label: 'Try again', onClick: () => report(true) }]" />
        </template>
        <template v-else>
          <p class="font-semibold">{{ TROUBLE_WORDS[kind].label }}</p>
          <UAlert v-if="problem" color="error" variant="subtle" title="Not written down" :description="problem" />
          <template v-if="made">
            <p>{{ has ? `${has} ${has === 'You' ? 'have' : 'has'} it already.` : 'Whoever is on duty is being called, one person at a time.' }}</p>
            <UButton label="Open it" trailing-icon="i-lucide-arrow-right" :to="at(made)" class="w-fit" />
          </template>
          <template v-else>
            <UFormField label="When were we told?" help="Leave it empty for just now.">
              <UInput v-model="told" type="time" />
            </UFormField>
            <UButton size="lg" block label="I've got it: show me the steps" :loading="busy" @click="report(true)" />
            <UButton size="lg" block color="neutral" variant="outline" label="Call whoever is on duty" :loading="busy" @click="report(false)" />
            <UButton color="neutral" variant="ghost" icon="i-lucide-arrow-left" label="Something else" class="w-fit" @click="kind = null" />
          </template>
        </template>
      </div>
    </template>
  </USlideover>
</template>
