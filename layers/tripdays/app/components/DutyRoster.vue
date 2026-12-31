<script setup lang="ts">
/** The duty roster (#1112, D475): who is called, in which order, on which days, and a day with an order of its own. Everyone on duty reads it; a sys-admin with two-step sign-in changes it */
import { fetchProblem } from '../../../booking/shared/utils/staff'
import { boardDay } from '../../shared/utils/tripBoard'

const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{ canEdit: boolean }>()
const emit = defineEmits<{ saved: [] }>()
const toast = useToast()
interface Person { userId: string | null, name: string, phone: string | null, weekdays: number[] }
interface Roster { version: string, people: Person[], days: Array<{ date: string, people: Array<string | null> }>, choices: Array<{ id: string, name: string }> }
const roster = ref<Roster | null>(null)
const draft = ref<Array<{ userId: string, name: string, phone: string, weekdays: number[] }>>([])
const reason = ref('')
const busy = ref(false)
const problem = ref('')
const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']] as const

function show(r: Roster) {
  roster.value = r
  draft.value = r.people.map(p => ({ userId: p.userId ?? '', name: p.name, phone: p.phone ?? '', weekdays: [...p.weekdays] }))
  reason.value = ''
  problem.value = ''
}
watch(open, async (is) => {
  if (!is) return
  try { show(await $fetch<Roster>('/api/trip-days/roster')) }
  catch (e) { problem.value = fetchProblem(e).message }
}, { immediate: true })

const free = computed(() => (roster.value?.choices ?? []).filter(c => !draft.value.some(p => p.userId === c.id)).map(c => ({ label: c.name, value: c.id })))
const adding = ref<string>()
watch(adding, (id) => {
  const c = roster.value?.choices.find(x => x.id === id)
  if (c) draft.value.push({ userId: c.id, name: c.name, phone: '', weekdays: [0, 1, 2, 3, 4, 5, 6] })
  adding.value = undefined
})
const move = (i: number, by: number) => { const [p] = draft.value.splice(i, 1); draft.value.splice(i + by, 0, p!) }
const toggle = (p: { weekdays: number[] }, d: number) => { p.weekdays = p.weekdays.includes(d) ? p.weekdays.filter(x => x !== d) : [...p.weekdays, d] }
const same = (a: number[], b: number[]) => [...a].sort().join() === [...b].sort().join()
const changed = computed(() => {
  const now = roster.value?.people ?? []
  return draft.value.length !== now.length || draft.value.some((p, i) => p.userId !== now[i]!.userId || p.phone !== (now[i]!.phone ?? '') || !same(p.weekdays, now[i]!.weekdays))
})

async function send(url: string, body: object, done: string) {
  busy.value = true
  problem.value = ''
  try {
    show(await $fetch<Roster>(url, { method: 'PUT', body }))
    toast.add({ title: done, color: 'success' })
    emit('saved')
  }
  catch (e) { problem.value = fetchProblem(e).message }
  busy.value = false
}
const save = () => send('/api/trip-days/roster', { people: draft.value.map(({ userId, phone, weekdays }) => ({ userId, phone, weekdays })), reason: reason.value, basedOn: roster.value!.version }, 'Roster saved')

// One day's own order: whoever is first that day, the rest after them as usual
const swapDay = ref('')
const swapFirst = ref<string>()
const names = computed(() => (roster.value?.people ?? []).filter(p => p.userId).map(p => ({ label: p.name, value: p.userId! })))
const nameOf = (id: string | null) => roster.value?.people.find(p => p.userId === id)?.name ?? 'Someone who has left'
const swap = () => send(`/api/trip-days/roster/days/${swapDay.value}`, { people: [swapFirst.value!, ...names.value.map(n => n.value).filter(v => v !== swapFirst.value)] }, `${boardDay(swapDay.value)} is set`)
const usual = (date: string) => send(`/api/trip-days/roster/days/${date}`, { people: [] }, `${boardDay(date)} is as usual again`)
const today = new Date().toISOString().slice(0, 10)
</script>

<template>
  <USlideover v-model:open="open" title="Duty roster" description="Who is called, from the top down, until somebody has it.">
    <template #body>
      <div class="space-y-6">
        <UAlert v-if="problem" color="error" variant="subtle" title="Not saved" :description="problem" />
        <p v-if="roster && !draft.length" class="rounded-lg border border-dashed border-default p-4 text-sm text-muted">Nobody is on it yet, so calls go to the attention addresses.{{ props.canEdit ? ' Add whoever is called first, then the next.' : '' }}</p>
        <ol v-if="roster" class="space-y-3" aria-label="Who is called, in order">
          <li v-for="(p, i) in draft" :key="p.userId" class="space-y-2 rounded-lg border border-default p-3">
            <div class="flex items-center justify-between gap-2">
              <b>{{ i + 1 }}. {{ p.name }}</b>
              <div v-if="props.canEdit" class="flex gap-1">
                <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-arrow-up" :aria-label="`Call ${p.name} earlier`" :disabled="i === 0" @click="move(i, -1)" />
                <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-arrow-down" :aria-label="`Call ${p.name} later`" :disabled="i === draft.length - 1" @click="move(i, 1)" />
                <UButton size="xs" color="error" variant="ghost" icon="i-lucide-x" :aria-label="`Take ${p.name} off`" @click="draft.splice(i, 1)" />
              </div>
            </div>
            <UInput v-if="props.canEdit" v-model="p.phone" type="tel" class="w-full" placeholder="024 123 4567" :aria-label="`${p.name}'s phone`" autocomplete="off" />
            <div class="flex flex-wrap gap-1" role="group" :aria-label="`${p.name}'s days`">
              <UButton v-for="[d, word] in DAYS" :key="d" size="xs" :label="word" :color="p.weekdays.includes(d) ? 'primary' : 'neutral'" :variant="p.weekdays.includes(d) ? 'soft' : 'outline'" :aria-pressed="p.weekdays.includes(d)" :disabled="!props.canEdit" @click="toggle(p, d)" />
            </div>
          </li>
        </ol>
        <template v-if="props.canEdit && roster">
          <UFormField label="Add someone" help="82Brands' own team. Add a person to the team first, in Settings → Members.">
            <USelect v-model="adding" :items="free" class="w-full" placeholder="Choose a person" :disabled="!free.length" />
          </UFormField>
          <form v-if="changed" class="space-y-2" @submit.prevent="save">
            <UFormField label="Why" required><UInput v-model="reason" class="w-full" maxlength="300" /></UFormField>
            <UButton type="submit" label="Save the roster" :loading="busy" :disabled="reason.trim().length < 3" />
          </form>
        </template>
        <section v-if="roster && (roster.days.length || (props.canEdit && names.length > 1))" class="space-y-2">
          <h3 class="font-semibold">Days with their own order</h3>
          <ul class="space-y-1 text-sm">
            <li v-for="d in roster.days" :key="d.date" class="flex items-center justify-between gap-2">
              <span>{{ boardDay(d.date) }}: {{ d.people.map(nameOf).join(', then ') }}</span>
              <UButton v-if="props.canEdit" size="xs" color="neutral" variant="ghost" label="As usual" @click="usual(d.date)" />
            </li>
          </ul>
          <form v-if="props.canEdit && names.length > 1 && !changed" class="flex flex-wrap items-end gap-2" @submit.prevent="swap">
            <UFormField label="On"><UInput v-model="swapDay" type="date" :min="today" required /></UFormField>
            <UFormField label="First is"><USelect v-model="swapFirst" :items="names" class="w-40" placeholder="Choose" /></UFormField>
            <UButton type="submit" color="neutral" variant="outline" label="Set the day" :loading="busy" :disabled="!swapDay || !swapFirst" />
          </form>
        </section>
      </div>
    </template>
  </USlideover>
</template>
