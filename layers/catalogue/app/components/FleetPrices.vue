<script setup lang="ts">
/** One price for a car, or for several that cost the same (#1119, D528): pick them, and set it beside them */
const props = defineProps<{ data: FleetData, slug: string }>()
const emit = defineEmits<{ saved: [] }>()
const toast = useToast()
const picked = ref<string[]>([])
const listed = computed(() => fleetListed(props.data.cars))
const mine = computed(() => listed.value.filter(c => picked.value.includes(c.id)))
const draft = ref<PriceDraft>(draftOf(null, props.data.area ?? ''))
/** The first car picked brings its own price, so "the same as that one" is two taps */
watch(picked, (now, was) => { if (now.length === 1 && !was.length) draft.value = draftOf(mine.value[0]?.price ?? null, props.data.area ?? '') })
const all = computed({ get: () => picked.value.length === props.data.cars.length && picked.value.length > 0, set: (v) => { picked.value = v ? props.data.cars.map(c => c.id) : [] } })
const pick = (id: string, on: boolean) => { picked.value = on ? [...picked.value, id] : picked.value.filter(x => x !== id) }
const HOW = computed(() => Object.fromEntries(PRICE_MODES.map(m => [m.value, m.label])))

const problem = ref('')
const reason = ref('')
const sold = computed(() => props.data.ownYes && props.data.cars.some(c => picked.value.includes(c.id) && c.cleared && !samePrice(c.price, priceOf(draft.value))))
const busy = ref(false)
async function save() {
  const price = priceOf(draft.value)
  problem.value = carPriceProblem(price, props.data.areas) ?? ''
  if (problem.value) return
  busy.value = true
  try {
    const { rows } = await saveFleetRows(props.slug, mine.value.map(({ id, seenAt, ...car }) => ({ key: id, id, seenAt, car: { ...car, price } })), reason.value)
    const no = rows.filter(r => !r.ok)
    problem.value = no.length ? no.length === rows.length || no.length === 1 ? no[0]!.message : `${no.length} cars weren't changed: ${no[0]!.message}` : ''
    if (no.length < rows.length) toast.add({ ...fleetSavedWords(rows), color: 'success' })
    picked.value = mine.value.filter(c => no.some(r => r.key === c.id)).map(c => c.id)
    if (!no.length) reason.value = ''
    emit('saved')
  }
  catch (e) { problem.value = asApiError(e)?.data?.statusMessage ?? 'Not saved. Try again.' }
  finally { busy.value = false }
}
</script>

<template>
  <div class="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
    <div class="flex flex-col gap-3">
      <p class="text-sm text-muted">
        Pick one car, or several that cost the same, and set the price beside them.
      </p>
      <div class="overflow-hidden rounded-lg border border-accented bg-default">
        <div class="flex items-center gap-3 border-b border-default bg-elevated px-3 py-2">
          <UCheckbox v-model="all" label="All of them" :disabled="!data.canEdit" />
        </div>
        <label v-for="c in data.cars" :key="c.id" class="grid cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 border-t border-default p-3 text-sm first:border-t-0 sm:grid-cols-[auto_8rem_minmax(0,1fr)_minmax(0,1.3fr)]" :class="{ 'bg-primary/10': picked.includes(c.id) }">
          <UCheckbox :model-value="picked.includes(c.id)" :disabled="!data.canEdit" :aria-label="`Pick ${c.plate}`" class="row-span-3 sm:row-span-1" @update:model-value="v => pick(c.id, !!v)" />
          <b class="text-highlighted">{{ c.plate }}</b>
          <span>{{ c.colour }} {{ c.make }} {{ c.model }}, {{ c.seats }} seats</span>
          <span><b v-if="c.price" class="font-semibold">{{ HOW[c.price.mode] }}: </b>{{ carPriceWords(c.price) }}<span v-if="c.asked" class="block text-warning">A change is waiting for 82Brands</span></span>
        </label>
      </div>
    </div>
    <form v-if="picked.length" class="flex flex-col gap-4 rounded-xl border border-default bg-default p-4 lg:sticky lg:top-4" novalidate @submit.prevent="save">
      <h3 class="font-semibold text-highlighted" aria-live="polite">
        {{ picked.length === 1 ? '1 car picked' : `${picked.length} cars picked` }}
      </h3>
      <FleetPriceForm v-model="draft" :areas="data.areas" :day-fuel="data.limits.dayFuel" :what="picked.length === 1 ? 'this car' : `these ${picked.length} cars`" :problem="problem" />
      <UFormField v-if="sold" label="Why does it change?" help="Guests are sold these cars as they are now, so a new price asks for two-step sign-in and a reason.">
        <UInput v-model="reason" :maxlength="300" autocomplete="off" class="w-full" />
      </UFormField>
      <UButton type="submit" :label="picked.length === 1 ? 'Save for 1 car' : `Save for ${picked.length} cars`" size="lg" block :loading="busy" />
    </form>
    <p v-else-if="data.canEdit" class="rounded-xl bg-elevated p-4 text-sm text-muted">
      Pick a car to see its price here.
    </p>
  </div>
</template>
