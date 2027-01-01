<script setup lang="ts">
/**
 * 82Brands' two lists for cars for hire (#1118, D527, D528): the types of
 * vehicle, and each country's cities and regions, which an owner picks a
 * price's area from. Saved whole, with a reason and two-step sign-in.
 */
import { areasProblem, FLEET_HOME, FLEET_TYPES_MOST, typesProblem, type FleetAreas, type VehicleType } from '../../shared/utils/fleet'

const props = defineProps<{ list: 'types' | 'areas' }>()
const emit = defineEmits<{ saved: [] }>()
const toast = useToast()
interface Answer { value: VehicleType[] | FleetAreas, updatedAt: string | null, history: { id: string, at: string, by: string, reason: string }[] }
const { data: current, refresh, error } = await useFetch<Answer>(`/api/admin/fleet/${props.list}`, { key: `admin-fleet-${props.list}` })
const copy = () => structuredClone(toRaw(current.value?.value ?? (props.list === 'types' ? [] : {})))
const draft = ref<VehicleType[] | FleetAreas>(copy())
watch(current, () => { draft.value = copy() })
const types = computed(() => draft.value as VehicleType[])
const areas = computed(() => draft.value as FleetAreas)
const changed = computed(() => JSON.stringify(draft.value) !== JSON.stringify(current.value?.value))
const problem = computed(() => props.list === 'types' ? typesProblem(draft.value) : areasProblem(draft.value))

// ---- Types
const SHAPES = VEHICLE_KINDS.map(k => ({ value: k, label: VEHICLES[k].name }))
/** A key is for good (cars carry it), so a new type gets one nobody has used: never made from its name */
const addType = () => { (draft.value as VehicleType[]).push({ key: `type_${Date.now().toString(36)}`, name: '', one: '', many: '', kind: 'car' }) }

// ---- Areas
const country = ref(FLEET_HOME)
const countries = computed(() => Object.entries(areas.value).map(([value, c]) => ({ value, label: c.name })))
const adding = ref('')
/** Every country by its name, worked out in the browser: no list of our own to go stale */
const others = ref<{ value: string, label: string }[]>([])
onMounted(() => {
  if (props.list !== 'areas') return
  const names = new Intl.DisplayNames('en-GB', { type: 'region', fallback: 'none' })
  const AZ = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
  others.value = AZ.flatMap(a => AZ.map(b => a + b)).filter(c => !/^(?:EU|EZ|UN|ZZ|QO|X[A-J]|X[L-Z])$/.test(c)).flatMap((value) => { const label = names.of(value); return label ? [{ value, label }] : [] }).sort((a, b) => a.label.localeCompare(b.label, 'en'))
})
function addCountry() {
  const c = others.value.find(o => o.value === adding.value)
  if (!c) return
  if (!areas.value[c.value]) areas.value[c.value] = { name: c.label, cities: [], regions: [] }
  country.value = c.value
  adding.value = ''
}

const reason = ref('')
const busy = ref(false)
async function save() {
  busy.value = true
  try {
    await $fetch(`/api/admin/fleet/${props.list}`, { method: 'PUT', body: { value: draft.value, reason: reason.value, basedOn: current.value?.updatedAt ?? null } })
    toast.add({ title: 'Saved', color: 'success' })
    reason.value = ''
    await refresh()
    emit('saved')
  }
  catch (e) { toast.add({ title: 'Not saved', description: asApiError(e)?.data?.statusMessage ?? 'Try again.', color: 'error' }) }
  finally { busy.value = false }
}
</script>

<template>
  <UCard>
    <template #header>
      <h2 class="font-semibold text-highlighted">
        {{ list === 'types' ? 'Types of vehicle' : 'Areas' }}
      </h2>
      <p class="text-sm text-muted">
        {{ list === 'types' ? 'What a car owner picks from. The shape is the one guests see drawn.' : 'The cities and regions an owner picks from when a car is priced by the day.' }}
      </p>
    </template>
    <UAlert v-if="error" color="error" variant="subtle" title="This didn't load" description="Try again in a moment." />
    <form v-else class="flex flex-col gap-4" novalidate @submit.prevent="save">
      <template v-if="list === 'types'">
        <fieldset v-for="(t, i) in types" :key="t.key" class="grid grid-cols-2 items-end gap-3 border-b border-default pb-4 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto]">
          <legend class="sr-only">
            {{ t.name || 'New type' }}
          </legend>
          <UFormField label="Name">
            <UInput v-model="t.name" placeholder="Minibus" class="w-full" />
          </UFormField>
          <UFormField label="Shape">
            <USelect v-model="t.kind" :items="SHAPES" class="w-full" />
          </UFormField>
          <UFormField label="One">
            <UInput v-model="t.one" placeholder="minibus" class="w-full" />
          </UFormField>
          <UFormField label="Several">
            <UInput v-model="t.many" placeholder="minibuses" class="w-full" />
          </UFormField>
          <UButton icon="i-lucide-trash-2" color="neutral" variant="ghost" :aria-label="`Take ${t.name || 'this type'} off`" @click="types.splice(i, 1)" />
        </fieldset>
        <UButton v-if="types.length < FLEET_TYPES_MOST" icon="i-lucide-plus" label="Add a type" color="neutral" variant="outline" class="self-start" @click="addType" />
      </template>
      <template v-else>
        <div class="flex flex-wrap items-end gap-3">
          <UFormField label="Country">
            <USelect v-model="country" :items="countries" class="w-56" />
          </UFormField>
          <UFormField label="Add a country">
            <USelectMenu v-model="adding" value-key="value" :items="others.filter(o => !areas[o.value])" placeholder="Choose one" class="w-56" />
          </UFormField>
          <UButton label="Add" icon="i-lucide-plus" color="neutral" variant="outline" :disabled="!adding" @click="addCountry" />
        </div>
        <template v-if="areas[country]">
          <UFormField label="Cities" help="Type one and press Enter.">
            <UInputTags v-model="areas[country]!.cities" placeholder="Another city" class="w-full" />
          </UFormField>
          <UFormField label="Regions" help="Type one and press Enter.">
            <UInputTags v-model="areas[country]!.regions" placeholder="Another region" class="w-full" />
          </UFormField>
        </template>
      </template>
      <p class="text-sm text-muted">
        {{ list === 'types' ? 'A type a car still is' : 'An area a car is priced by' }} can't be taken off until its owner has picked another.
      </p>
      <template v-if="changed">
        <p v-if="problem" class="text-sm text-error" role="alert">
          {{ problem }}
        </p>
        <UFormField label="Why does it change?" required>
          <UInput v-model="reason" :maxlength="300" class="w-full" />
        </UFormField>
        <div class="flex gap-2">
          <UButton type="submit" label="Save" :loading="busy" :disabled="!!problem || reason.trim().length < 3" />
          <UButton label="Undo" color="neutral" variant="ghost" @click="draft = copy()" />
        </div>
      </template>
      <details v-if="current?.history.length" class="text-sm text-muted">
        <summary class="cursor-pointer">
          Changes
        </summary>
        <ul class="mt-2 flex flex-col gap-1">
          <li v-for="h in current.history" :key="h.id">
            {{ fleetDay(h.at.slice(0, 10)) }}, {{ h.by }}: {{ h.reason }}
          </li>
        </ul>
      </details>
    </form>
  </UCard>
</template>
