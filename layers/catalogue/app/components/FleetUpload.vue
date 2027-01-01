<script setup lang="ts">
/**
 * An owner's own spreadsheet, or rows they pasted with its headings, made
 * into cars in two looks (#1119, D529): do these columns match, then what
 * will be added, changed and left, with what is wrong beside each cell. It
 * is read on their device; only cars that are ready are sent, once they say.
 */
import { areaIn, carsIn, changesSold, checkRows, headingRow, manyOf, matchColumns, savesOf, severalOf, SHEET_FIELDS, sheetFieldLabel, typeWordsIn, type CheckedRow, type ColumnMatch, type SheetCells, type SheetField, type SheetRow } from '../../shared/utils/fleetSheet'
import type { DriverChoice } from '../../shared/utils/fleet'

const props = defineProps<{ data: FleetData, slug: string, source: { cells: string[][], more: boolean, name: string }, refresh: () => Promise<unknown> }>()
const emit = defineEmits<{ done: [], another: [] }>()
const toast = useToast()
const step = ref<'match' | 'check'>('match')

// ---- Do these match?
/** -1: no row names the columns, so the first is a car like the rest */
const at = headingRow(props.source.cells)
const headings = props.source.cells[at] ?? []
const match = ref<ColumnMatch[]>(Array.from({ length: Math.max(...props.source.cells.map(r => r.length)) }, (_, i) => matchColumns(headings)[i] ?? 'leave'))
const PHONE = /phone|tel\b|telephone|mobile|whatsapp|contact|email/i
const columns = computed(() => match.value.map((f, i) => {
  const kept = [...new Set(props.source.cells.slice(at + 1).map(r => (r[i] ?? '').trim()).filter(Boolean))]
  const phone = PHONE.test(headings[i] ?? '')
  return {
    i, heading: headings[i]?.trim() || `Column ${i + 1}`, used: kept.length > 0, to: f, sample: phone ? 'Not read' : kept.slice(0, 3).join(', '),
    note: phone && f === 'leave' ? 'Phone numbers aren\'t kept' : (f === 'inside' || f === 'outside') && !/day|daily/i.test(headings[i] ?? '') ? 'Is this for a day?' : f === 'many' ? '3 in a row makes 3 cars' : ''
  }
}).filter(c => c.used))
const GOES: { value: ColumnMatch, label: string }[] = [...SHEET_FIELDS.slice(0, 4).map(f => ({ value: f.key as ColumnMatch, label: f.label as string })), { value: 'makeModel', label: 'Make and model' }, ...SHEET_FIELDS.slice(4).map(f => ({ value: f.key as ColumnMatch, label: f.label as string })), { value: 'leave', label: 'Leave it out' }]
/** A field is one column's: choosing it here takes it from there */
const choose = (i: number, to: ColumnMatch) => { match.value = match.value.map((f, j) => j === i ? to : f === to && to !== 'leave' ? 'leave' : f) }
const read = computed(() => carsIn(props.source.cells, at, match.value))
const found = computed<SheetRow[]>(() => read.value.cars)
const inRows = computed(() => new Set(found.value.map(r => r.n)).size)
const typeWords = ref<Record<string, string | null>>({})
const words = computed(() => typeWordsIn(found.value, props.data.types).map(w => ({ ...w, type: typeWords.value[w.word] ?? w.type })))
const areaItems = computed(() => [...props.data.areas.cities, ...props.data.areas.regions.filter(r => !props.data.areas.cities.includes(r))])
const area = ref(areaIn(headings, props.data.areas) ?? props.data.area ?? '')
const asksArea = computed(() => (match.value.includes('inside') || match.value.includes('outside')) && !match.value.includes('area'))
const missing = computed(() => (['airCon', 'bigBags', 'childSeats'] as SheetField[]).filter(f => !match.value.includes(f)).map(f => sheetFieldLabel(f).toLowerCase()))
/** A file that gives day prices and never says who drives: asked once, not taken for granted */
const asksDriver = computed(() => (match.value.includes('inside') || match.value.includes('outside')) && !match.value.includes('driver'))
const driver = ref<DriverChoice>()
const driverAdds = ref('')
const asked = ref(false)
const areaMissing = computed(() => asksArea.value && !area.value)
const driverMissing = computed(() => asksDriver.value && !driver.value)
const addsMissing = computed(() => asksDriver.value && driver.value === 'optional' && !((typedPesewas(driverAdds.value) ?? 0) > 0))
const noPrice = computed(() => !match.value.some(f => ['inside', 'outside', 'km', 'start'].includes(f)))

// ---- Check before you save
/** What they put right, and the cars done with: kept when they go back and match a column again */
const fixes = ref<Record<string, SheetCells>>({})
const sames = ref<Record<string, string | null>>({})
const savedKeys = ref<string[]>([])
const leftOut = ref<string[]>([])
const rows = computed<SheetRow[]>(() => found.value.flatMap((r) => {
  const many = fixes.value[r.key]?.many
  const n = many ? manyOf(many) : null
  return n ? severalOf(r, n) : many ? [{ ...r, cells: { ...r.cells, many } }] : [r]
}).filter(r => !savedKeys.value.includes(r.key) && !leftOut.value.includes(r.key)).map((r) => {
  const { many: _many, ...fixed } = fixes.value[r.key] ?? {}
  return { ...r, cells: { ...r.cells, ...fixed }, ...(r.key in sames.value ? { sameAs: sames.value[r.key] } : {}) }
}))
function toCheck() {
  asked.value = true
  if (areaMissing.value || driverMissing.value || addsMissing.value) return
  step.value = 'check'
  nextTick(() => document.querySelector('#fleet-upload')?.scrollIntoView({ block: 'start' }))
}
/** Plates of this file's rows that are on the list now */
const saved = ref<string[]>([])
const plan = computed(() => checkRows(rows.value, fleetContext(props.data, { typeWords: Object.fromEntries(words.value.map(w => [w.word, w.type])), area: area.value, areaSaid: asksArea.value, saved: saved.value, ...(asksDriver.value && driver.value ? { driver: driver.value, driverAdds: driverAdds.value } : {}) })))
const of = (what: CheckedRow['what']) => plan.value.rows.filter(r => r.what === what)
const [needs, changes, adds, same] = [computed(() => of('needs')), computed(() => of('change')), computed(() => of('add')), computed(() => of('same'))]
const ready = computed(() => savesOf(plan.value.rows))
const sold = computed(() => props.data.ownYes && changes.value.some(changesSold))
const reason = ref('')
const refused = ref<Record<string, string>>({})
function put(key: string, f: SheetField, v: string) {
  const { [key]: _, ...rest } = refused.value
  refused.value = rest
  fixes.value = { ...fixes.value, [key]: { ...fixes.value[key], [f]: v.trim() } }
}
const is = (key: string, id: string | null) => { sames.value = { ...sames.value, [key]: id } }
const out = (key: string) => { leftOut.value = [...leftOut.value, key] }

const busy = ref(false)
async function save() {
  busy.value = true
  try {
    const sent = ready.value
    const same0 = same.value
    const { rows: answers, failed } = await saveFleetRows(props.slug, sent, reason.value, props.data.limits.sheetRows)
    const ok = new Set(answers.filter(a => a.ok).map(a => a.key))
    await props.refresh()
    refused.value = Object.fromEntries(answers.flatMap(a => a.ok ? [] : [[a.key, a.message]]))
    if (ok.size) toast.add({ ...fleetSavedWords(answers), color: 'success' })
    // What was the same needs nothing more either
    saved.value = [...saved.value, ...sent.filter(s => ok.has(s.key)).map(s => s.car.plate), ...same0.map(s => s.car.plate)]
    savedKeys.value = [...savedKeys.value, ...ok, ...same0.map(s => s.row.key)]
    if (failed) toast.add({ title: ok.size ? 'The rest weren\'t saved' : 'Not saved', description: failed, color: 'error' })
    else reason.value = ''
    if (!rows.value.length && !failed) emit('done')
  }
  finally { busy.value = false }
}
defineExpose({ dirty: computed(() => rows.value.length > 0 && (step.value === 'check' || Object.keys(fixes.value).length + savedKeys.value.length > 0)) })

const PRICES = ['mode', 'area', 'inside', 'outside', 'driver', 'driverAdds', 'km', 'least', 'start'] as SheetField[]
const SHOWN = ['type', 'seats', 'make', 'model', 'year', 'colour', 'plate'] as const satisfies readonly SheetField[]
const rest = (r: CheckedRow) => ['many', ...PRICES, 'airCon', 'bigBags', 'childSeats'].filter(f => r.problems[f as SheetField]) as SheetField[]
const shown = (r: CheckedRow, f: typeof SHOWN[number]) => f === 'type' ? typeOf(props.data.types, r.car.type).name : String(r.car[f] || '')
const was = (r: CheckedRow, f: SheetField) => r.changed.find(c => c.field === f)?.before
const more = (r: CheckedRow) => r.changed.filter(c => !(SHOWN as readonly string[]).includes(c.field) && c.field !== 'mode')
const title = (r: CheckedRow) => [r.car.colour, r.car.make, r.car.model].filter(Boolean).join(' ') || 'A car'
const driving = (r: CheckedRow) => r.car.price?.mode === 'day' && r.car.price.driver === 'always' ? ', with a driver' : ''
const cars = (n: number) => `${n} ${n === 1 ? 'car' : 'cars'}`
</script>

<template>
  <section id="fleet-upload" class="flex scroll-mt-4 flex-col gap-6" aria-live="off">
    <template v-if="step === 'match'">
      <div class="max-w-3xl">
        <h2 class="text-xl font-semibold text-highlighted">
          Do these match?
        </h2>
        <p class="mt-1 text-muted">
          {{ savedKeys.length ? `${cars(rows.length)} still to save.` : found.length ? `There ${found.length === 1 ? 'is 1 car' : `are ${found.length} cars`} in your ${inRows === 1 ? 'row' : `${inRows} rows`}.` : 'We can\'t see any cars yet.' }} Look down the right side, change what's wrong, then check the cars. Nothing is saved yet.
        </p>
        <UAlert v-if="at < 0" color="neutral" variant="subtle" class="mt-3" title="Your file has no names over its columns" description="Say what each one is. Every row is read as a car, the first too." />
        <UAlert v-if="source.more" color="warning" variant="subtle" class="mt-3" :title="`We read the first ${data.limits.sheetRows} rows`" description="Upload the rest in a second file." />
      </div>
      <div class="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <ul class="overflow-hidden rounded-lg border border-accented bg-default">
          <li class="hidden grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)] gap-3 bg-elevated px-3 py-2 text-sm font-semibold sm:grid" aria-hidden="true">
            <span>In your file</span><span>What's in it</span><span>Goes to</span>
          </li>
          <li v-for="c in columns" :key="c.i" class="grid gap-x-3 gap-y-1 border-t border-default p-3 text-sm first:border-t-0 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)] sm:items-center">
            <b class="break-words font-medium text-highlighted">{{ c.heading }}</b>
            <span class="break-words text-muted">{{ c.sample }}</span>
            <span class="flex flex-wrap items-center gap-x-3 gap-y-1">
              <USelect :model-value="c.to" :items="GOES" :aria-label="`${c.heading} goes to`" class="w-52" @update:model-value="v => choose(c.i, v as ColumnMatch)" />
              <span v-if="c.note" class="text-muted">{{ c.note }}</span>
            </span>
          </li>
        </ul>
        <div class="flex flex-col gap-4">
          <div v-if="words.length" class="rounded-xl border border-default bg-default p-4">
            <h3 class="font-semibold text-highlighted">
              Your words for the type
            </h3>
            <div v-for="w in words" :key="w.word" class="flex items-center justify-between gap-3 border-t border-default py-2 text-sm first-of-type:border-t-0">
              <span class="min-w-0"><b class="block break-words font-medium">{{ w.word }}</b><span class="text-muted">{{ cars(w.cars) }}</span></span>
              <USelect :model-value="w.type ?? undefined" :items="data.types.map(t => ({ value: t.key, label: t.name }))" placeholder="Choose" :aria-label="`${w.word} is a`" class="w-32" @update:model-value="v => { typeWords = { ...typeWords, [w.word]: String(v) } }" />
            </div>
          </div>
          <UFormField v-if="asksArea" label="Your prices for a day are in" help="A day outside it has the other price." :error="asked && areaMissing ? 'Choose the area your day price is for' : undefined">
            <USelect v-model="area" :items="areaItems" placeholder="Choose an area" class="w-full" />
          </UFormField>
          <UFormField v-if="asksDriver" label="Do they come with a driver?" help="Your file doesn't say. You can change one car's later, in Prices." :error="asked && driverMissing ? 'Say whether they come with a driver' : undefined">
            <USelect v-model="driver" :items="[{ value: 'always', label: 'Always' }, { value: 'optional', label: 'If the guest wants one' }, { value: 'never', label: 'Never' }]" placeholder="Choose" class="w-full" />
          </UFormField>
          <UFormField v-if="asksDriver && driver === 'optional'" label="A driver adds, a day" :error="asked && addsMissing ? 'An amount in cedis' : undefined">
            <UInput v-model="driverAdds" inputmode="decimal" autocomplete="off" class="w-full">
              <template #leading>
                GH₵
              </template>
            </UInput>
          </UFormField>
          <UButton :label="`Check the ${cars(rows.length)}`" size="lg" block :disabled="!rows.length" @click="toCheck" />
          <UButton label="Choose another file" color="neutral" variant="outline" size="lg" block @click="emit('another')" />
          <p v-if="read.passed.length" class="text-sm text-muted">
            {{ read.passed.length === 1 ? `Row ${read.passed[0]} isn't a car, so we left it out.` : `Rows ${read.passed.slice(0, 5).join(', ')}${read.passed.length > 5 ? ' and more' : ''} aren't cars, so we left them out.` }}
          </p>
          <p v-if="missing.length || noPrice" class="text-sm text-muted">
            <template v-if="missing.length">
              Your file doesn't say {{ missing.join(', ').replace(/, ([^,]*)$/, ' or $1') }}. New cars get none; change them in the sheet after.
            </template>
            <template v-if="noPrice">
              No prices in it either: set them in Prices, several cars at a time.
            </template>
          </p>
          <p class="text-sm text-muted">
            We read the first sheet, as plain values. Formulas and links in it aren't used, and the file isn't kept.
          </p>
        </div>
      </div>
    </template>

    <template v-else>
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div class="max-w-3xl">
          <h2 class="text-xl font-semibold text-highlighted">
            Check before you save
          </h2>
          <p class="mt-1">
            <b v-if="rows.length > same.length">{{ ready.length }} of {{ cars(rows.length - same.length) }} {{ ready.length === 1 ? 'is' : 'are' }} ready.</b>
            <b v-else>Every car in it is as it is on your list.</b>
            <template v-if="needs.length && ready.length">
              Save {{ ready.length === 1 ? 'it' : 'them' }} now and the other {{ needs.length }} {{ needs.length === 1 ? 'stays' : 'stay' }} here until you've put {{ needs.length === 1 ? 'it' : 'them' }} right.
            </template>
          </p>
        </div>
        <div class="flex gap-2">
          <UButton label="Back" color="neutral" variant="outline" size="lg" @click="step = 'match'" />
          <UButton v-if="ready.length" :label="`Save the ${ready.length} ready`" size="lg" :loading="busy" @click="save" />
          <UButton v-else-if="!needs.length" label="Done" size="lg" @click="emit('done')" />
        </div>
      </div>
      <UFormField v-if="sold" label="Why do they change?" help="Guests are sold some of these cars as they are now, so a new type, seats or price asks for two-step sign-in and a reason." class="max-w-xl">
        <UInput v-model="reason" :maxlength="300" autocomplete="off" class="w-full" />
      </UFormField>

      <p v-if="leftOut.length" class="text-sm">
        You left out {{ cars(leftOut.length) }}. <button type="button" class="font-medium text-primary underline" @click="leftOut = []">
          Put {{ leftOut.length === 1 ? 'it' : 'them' }} back
        </button>
      </p>
      <template v-for="group in [{ key: 'needs', list: needs, h: `${needs.length} ${needs.length === 1 ? 'needs' : 'need'} you` }, { key: 'change', list: changes, h: `${changes.length} ${changes.length === 1 ? 'changes' : 'change'}` }]" :key="group.key">
        <section v-if="group.list.length" class="flex flex-col gap-2" :class="{ 'opacity-60': busy }" :inert="busy" :aria-label="group.h">
          <div>
            <h3 class="font-semibold text-highlighted">
              {{ group.h }}
            </h3>
            <p v-if="group.key === 'change'" class="text-sm text-muted">
              Matched by number plate. {{ data.ownYes ? '' : 'A new type, number of seats or price goes to 82Brands for a yes, and the old one stands until then.' }}
            </p>
          </div>
          <div class="overflow-hidden rounded-lg border border-accented bg-default text-sm">
            <div class="hidden grid-cols-[3rem_1.1fr_1.1fr_1.2fr_1.2fr_0.9fr_1fr_1.7fr_1.7fr] gap-px bg-elevated px-2 py-2 font-semibold lg:grid [&>*]:px-1.5" aria-hidden="true">
              <span>Row</span><span v-for="f in SHOWN" :key="f">{{ sheetFieldLabel(f) }}</span><span>Price</span>
            </div>
            <div v-for="r in group.list" :key="r.row.key" class="border-t border-default px-2 py-2 lg:grid lg:grid-cols-[3rem_1.1fr_1.1fr_1.2fr_1.2fr_0.9fr_1fr_1.7fr_1.7fr] lg:first:border-t-0 [&>*]:px-1.5" role="group" :aria-label="`Row ${r.row.n}: ${title(r)}`">
              <p class="text-muted lg:py-1">
                <span class="lg:sr-only">Row </span>{{ r.row.n }}<span class="font-medium text-highlighted lg:hidden">: {{ title(r) }}<template v-if="r.car.plate && !r.problems.plate">, {{ r.car.plate }}</template></span>
              </p>
              <div v-for="f in SHOWN" :key="f" class="min-w-0" :class="r.problems[f] || (f === 'plate' && r.maybe) ? 'my-1 rounded border-2 border-error bg-error/10 p-2 lg:my-0' : was(r, f) ? 'py-1' : 'hidden py-1 lg:block'">
                <template v-if="r.problems[f]">
                  <label class="block text-xs font-semibold" :for="`${r.row.key}-${f}`"><span class="lg:sr-only">{{ sheetFieldLabel(f) }}</span></label>
                  <select v-if="f === 'type'" :id="`${r.row.key}-${f}`" class="w-full rounded border border-accented bg-default p-1.5" @change="put(r.row.key, f, ($event.target as HTMLSelectElement).value)">
                    <option value="">
                      {{ r.row.cells.type || 'Choose' }}
                    </option>
                    <option v-for="t in data.types" :key="t.key" :value="t.key">
                      {{ t.name }}
                    </option>
                  </select>
                  <input v-else :id="`${r.row.key}-${f}`" :value="r.row.cells[f] ?? ''" autocomplete="off" :maxlength="120" class="w-full min-w-0 rounded border border-accented bg-default p-1.5" aria-invalid="true" :aria-describedby="`${r.row.key}-${f}-why`" @change="put(r.row.key, f, ($event.target as HTMLInputElement).value)">
                  <p :id="`${r.row.key}-${f}-why`" class="mt-1 text-xs font-semibold text-error">
                    {{ r.problems[f]!.message }}
                  </p>
                  <UButton v-if="r.problems[f]!.offer" :label="r.problems[f]!.offer!.label" size="xs" color="neutral" variant="outline" class="mt-1.5" @click="put(r.row.key, f, r.problems[f]!.offer!.value)" />
                </template>
                <template v-else>
                  <span class="text-muted lg:hidden">{{ sheetFieldLabel(f) }}: </span>
                  <del v-if="was(r, f)" class="mr-1.5 text-muted"><span class="sr-only">was </span>{{ was(r, f) }}</del><span class="break-words" :class="{ 'font-semibold': was(r, f) || f === 'plate' }">{{ shown(r, f) }}</span>
                  <template v-if="f === 'plate' && r.maybe">
                    <p class="my-1.5">
                      It looks like {{ r.maybe.length === 1 ? 'your' : 'one of yours with a new plate:' }} <b v-if="r.maybe.length === 1" class="whitespace-nowrap">{{ r.maybe[0]!.plate }}</b><template v-if="r.maybe.length === 1">, which isn't in this file.</template>
                    </p>
                    <span class="flex flex-wrap gap-1.5">
                      <UButton v-if="r.maybe.length === 1" label="Same car, new plate" size="xs" color="neutral" variant="outline" @click="is(r.row.key, r.maybe[0]!.id)" />
                      <select v-else class="w-full rounded border border-accented bg-default p-1.5" :aria-label="`Which of your cars is row ${r.row.n}?`" @change="is(r.row.key, ($event.target as HTMLSelectElement).value)">
                        <option value="">
                          Which one?
                        </option>
                        <option v-for="m in r.maybe" :key="m.id" :value="m.id">
                          {{ m.plate }}, {{ m.colour }}
                        </option>
                      </select>
                      <UButton :label="r.maybe.length === 1 ? 'Another car' : 'A car you don\'t have yet'" size="xs" color="neutral" variant="outline" @click="is(r.row.key, null)" />
                    </span>
                  </template>
                </template>
              </div>
              <div class="min-w-0 py-1" :class="{ 'hidden lg:block': !rest(r).length && !was(r, 'mode') && !more(r).length && !refused[r.row.key] && group.key === 'change' }">
                <div v-for="f in rest(r)" :key="f" class="mb-2 rounded border-2 border-error bg-error/10 p-2">
                  <label class="block text-xs font-semibold" :for="`${r.row.key}-${f}`">{{ sheetFieldLabel(f) }}</label>
                  <select v-if="f === 'mode'" :id="`${r.row.key}-${f}`" class="w-full rounded border border-accented bg-default p-1.5" @change="put(r.row.key, f, ($event.target as HTMLSelectElement).value)">
                    <option value="">
                      {{ r.row.cells.mode || 'Choose' }}
                    </option>
                    <option v-for="m in PRICE_MODES" :key="m.value">
                      {{ m.label }}
                    </option>
                  </select>
                  <select v-else-if="f === 'area'" :id="`${r.row.key}-${f}`" class="w-full rounded border border-accented bg-default p-1.5" @change="put(r.row.key, f, ($event.target as HTMLSelectElement).value)">
                    <option value="">
                      {{ r.row.cells.area || 'Choose' }}
                    </option>
                    <option v-for="a in areaItems" :key="a">
                      {{ a }}
                    </option>
                  </select>
                  <input v-else :id="`${r.row.key}-${f}`" :value="r.row.cells[f] ?? ''" autocomplete="off" :maxlength="120" class="w-full min-w-0 rounded border border-accented bg-default p-1.5" aria-invalid="true" @change="put(r.row.key, f, ($event.target as HTMLInputElement).value)">
                  <p class="mt-1 text-xs font-semibold text-error">
                    {{ r.problems[f]!.message }}
                  </p>
                </div>
                <template v-if="!rest(r).some(f => PRICES.includes(f))">
                  <del v-if="was(r, 'mode')" class="mr-1.5 block text-muted"><span class="sr-only">was </span>{{ was(r, 'mode') }}</del>
                  <span :class="{ 'font-semibold': was(r, 'mode'), 'hidden lg:inline': !was(r, 'mode') }">{{ carPriceWords(r.car.price) }}</span>
                </template>
                <p v-for="c in more(r)" :key="c.field">
                  {{ sheetFieldLabel(c.field) }}: <del class="text-muted">{{ c.before }}</del> <b>{{ c.after }}</b>
                </p>
                <p v-if="refused[r.row.key]" class="font-semibold text-error" role="alert">
                  {{ refused[r.row.key] }}
                </p>
                <UButton label="Leave this one out" size="xs" color="neutral" variant="ghost" class="mt-1 -ml-2" @click="out(r.row.key)" />
              </div>
            </div>
          </div>
        </section>
      </template>

      <section v-if="adds.length" class="flex flex-col gap-2" :class="{ 'opacity-60': busy }" :inert="busy" :aria-label="`${adds.length} new`">
        <div>
          <h3 class="font-semibold text-highlighted">
            {{ adds.length }} {{ adds.length === 1 ? 'is' : 'are' }} new
          </h3>
          <p class="text-sm text-muted">
            This is what we read. {{ adds.length === 1 ? 'It\'s' : 'They\'re' }} added when you save.
          </p>
        </div>
        <ul class="overflow-hidden rounded-lg border border-accented bg-default text-sm">
          <li v-for="r in adds" :key="r.row.key" class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 border-t border-default px-3 py-2 first:border-t-0 lg:grid-cols-[9rem_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,2fr)_auto]">
            <b class="text-highlighted">{{ r.car.plate }}</b>
            <span class="col-start-1 lg:col-start-auto">{{ title(r) }}, {{ r.car.year }}</span>
            <span class="col-start-1 lg:col-start-auto">{{ typeOf(data.types, r.car.type).name }}, {{ r.car.seats }} {{ r.car.seats === 1 ? 'seat' : 'seats' }}{{ r.car.airCon ? ', air con' : '' }}</span>
            <span class="col-start-1 lg:col-start-auto">{{ carPriceWords(r.car.price) }}{{ driving(r) }}</span>
            <UButton label="Leave this one out" :aria-label="`Leave this one out: ${r.car.plate}`" size="xs" color="neutral" variant="ghost" class="col-start-2 row-span-4 row-start-1 lg:col-start-auto lg:row-span-1 lg:row-start-auto" @click="out(r.row.key)" />
            <p v-if="refused[r.row.key]" class="col-span-full font-semibold text-error" role="alert">
              {{ refused[r.row.key] }}
            </p>
          </li>
        </ul>
      </section>

      <div class="grid items-start gap-3 md:grid-cols-2">
        <details v-for="g in [{ key: 'same', h: `${same.length} ${same.length === 1 ? 'is' : 'are'} the same`, p: 'Nothing to do', list: same.map(r => ({ key: r.row.key, words: `${r.car.plate}, ${title(r)}`, no: '' })) }, { key: 'left', h: `${plan.left.length} ${plan.left.length === 1 ? 'isn\'t' : 'aren\'t'} in your file`, p: plan.left.length === 1 ? 'It stays as it is' : 'They stay as they are', list: plan.left.map(c => ({ key: c.id, words: `${c.plate}, ${c.colour} ${c.make} ${c.model}`, no: '' })) }].filter(x => x.list.length)" :key="g.key" class="rounded-xl border border-default bg-default p-4 text-sm" :open="g.list.some(x => x.no)">
          <summary class="cursor-pointer">
            <b class="text-highlighted">{{ g.h }}</b><span class="block text-muted">{{ g.p }}</span>
          </summary>
          <ul class="mt-2 flex flex-col gap-1">
            <li v-for="x in g.list" :key="x.key">
              {{ x.words }}<span v-if="x.no" class="block font-semibold text-error">{{ x.no }}</span>
            </li>
          </ul>
        </details>
      </div>
    </template>
  </section>
</template>
