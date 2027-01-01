<script setup lang="ts">
/**
 * The cars as a sheet to type in, on a laptop (#1119, D529): a row a car and
 * an empty one at the end. Rows copied from Excel or Google Sheets are pasted
 * where the cursor is; with their headings, they go through the same match as
 * a file. What is wrong is said in the cell, and the good rows save without
 * the rest. Prices are on the other tab.
 */
import { GRID_FIELDS, pasteAt, readDelimited, savesOf, sheetFieldLabel, type CheckedRow, type SheetCells, type SheetField, type SheetRow } from '../../shared/utils/fleetSheet'

const props = defineProps<{ data: FleetData, slug: string, refresh: () => Promise<unknown> }>()
const emit = defineEmits<{ pasted: [cells: string[][]] }>()
const toast = useToast()
/** What was typed over each car, and the new rows */
const edits = ref<Record<string, SheetCells>>({})
const news = ref<{ key: string, cells: SheetCells }[]>([])
let made = 0
const newRow = (cells: SheetCells = {}) => ({ key: `new${++made}`, cells })
const empty = (c: SheetCells) => !Object.values(c).some(Boolean)
const spare = () => { if (!news.value.length || !empty(news.value.at(-1)!.cells)) news.value.push(newRow()) }
if (props.data.canEdit) spare()

const listed = computed(() => fleetListed(props.data.cars))
const rows = computed<SheetRow[]>(() => [
  ...props.data.cars.map((c, i) => ({ key: c.id, n: i + 1, cells: edits.value[c.id] ?? {}, sameAs: c.id })),
  ...news.value.map((r, i) => ({ key: r.key, n: props.data.cars.length + i + 1, cells: { airCon: 'Yes', ...r.cells }, sameAs: null })).filter((_, i) => !empty(news.value[i]!.cells))
])
const checked = computed(() => new Map(checkRows(rows.value, fleetContext(props.data)).rows.map(r => [r.row.key, r])))
/** What the server said about a row that wasn't saved, until it is typed in again */
const refused = ref<Record<string, string>>({})
const tried = ref(false)
interface Line { key: string, n: number, car?: FleetCarData, cells: SheetCells, row?: CheckedRow }
const lines = computed<Line[]>(() => [
  ...props.data.cars.map((c, i) => ({ key: c.id, n: i + 1, car: c, cells: { ...gridCells(listed.value[i]!), ...edits.value[c.id] }, row: edits.value[c.id] ? checked.value.get(c.id) : undefined })),
  ...news.value.map((r, i) => ({ key: r.key, n: props.data.cars.length + i + 1, cells: r.cells, row: empty(r.cells) ? undefined : checked.value.get(r.key) }))
])
/** A cell that is wrong is said at once; one still empty only once they have tried to save */
const wrong = (l: Line, f: SheetField) => { const p = l.row?.problems[f]; return p && (l.cells[f] || tried.value) ? p : undefined }
const ready = computed(() => savesOf([...checked.value.values()]))
const held = computed(() => lines.value.filter(l => l.row?.what === 'needs'))
const dirty = computed(() => ready.value.length + held.value.length > 0)
defineExpose({ dirty })
const sold = computed(() => props.data.ownYes && ready.value.some(s => changesSold(checked.value.get(s.key)!)))
const reason = ref('')

function put(l: Line, f: SheetField, v: string) {
  const { [l.key]: _, ...rest } = refused.value
  refused.value = rest
  if (l.car) edits.value = { ...edits.value, [l.key]: { ...edits.value[l.key], [f]: v.trim() } }
  else {
    news.value = news.value.map(r => r.key === l.key ? { ...r, cells: { ...r.cells, [f]: v.trim() } } : r)
    spare()
  }
}
const drop = (key: string) => { news.value = news.value.filter(r => r.key !== key); spare() }

const grid = useTemplateRef<HTMLTableElement>('grid')
const cellAt = (r: number, c: number) => grid.value?.querySelector<HTMLElement>(`[data-cell="${r}.${c}"]`)
/** Enter and the arrows go down and up a column, as in a sheet; Tab goes along it by itself */
function keys(e: KeyboardEvent, r: number, c: number) {
  const list = (e.target as HTMLElement).tagName === 'SELECT'
  const to = e.key === 'Enter' ? e.shiftKey ? -1 : 1 : list ? 0 : e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
  if (!to) return
  const next = cellAt(r + to, c)
  if (!next) return
  e.preventDefault()
  ;(e.target as HTMLElement).blur()
  nextTick(() => cellAt(r + to, c)?.focus())
}
function paste(e: ClipboardEvent, r: number, c: number) {
  const text = e.clipboardData?.getData('text/plain') ?? ''
  if (!/[\t\n]/.test(text.trimEnd())) return
  e.preventDefault()
  const cells = readDelimited(text)
  if (headingRow(cells) >= 0) { emit('pasted', cells); return }
  const most = props.data.limits.sheetRows
  if (cells.length > most) toast.add({ title: `Only the first ${most} rows were pasted`, color: 'warning' })
  const all = pasteAt(lines.value.map(l => l.cells), r, c, cells.slice(0, most), props.data.types)
  const over: Record<string, SheetCells> = { ...edits.value }
  props.data.cars.forEach((car, i) => {
    const was = lines.value[i]!.cells
    const changed = Object.fromEntries(GRID_FIELDS.filter(f => all[i]![f] !== was[f]).map(f => [f, all[i]![f] ?? '']))
    if (Object.keys(changed).length) over[car.id] = { ...edits.value[car.id], ...changed }
  })
  edits.value = over
  news.value = all.slice(props.data.cars.length).map((x, i) => news.value[i] ? { ...news.value[i]!, cells: x } : newRow(x))
  spare()
}

const busy = ref(false)
async function save() {
  tried.value = true
  if (!ready.value.length) {
    await nextTick()
    grid.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
    return
  }
  busy.value = true
  try {
    const { rows: answers, failed } = await saveFleetRows(props.slug, ready.value, reason.value, props.data.limits.sheetRows)
    // The list as it is now, before a row that was saved goes: also when an answer was lost, or a car changed meanwhile
    await props.refresh()
    const ok = new Set(answers.filter(a => a.ok).map(a => a.key))
    edits.value = Object.fromEntries(Object.entries(edits.value).filter(([k]) => !ok.has(k)))
    news.value = news.value.filter(r => !ok.has(r.key))
    refused.value = Object.fromEntries(answers.flatMap(a => a.ok ? [] : [[a.key, a.message]]))
    spare()
    if (ok.size) {
      toast.add({ ...fleetSavedWords(answers), color: 'success' })
      if (!failed) reason.value = ''
    }
    if (failed) toast.add({ title: ok.size ? 'The rest weren\'t saved' : 'Not saved', description: failed, color: 'error' })
  }
  finally { busy.value = false }
}
const undo = () => { edits.value = {}; news.value = []; refused.value = {}; tried.value = false; spare() }
const needs = computed(() => { const l = held.value[0]; if (!l) return ''; const f = GRID_FIELDS.find(x => l.row!.problems[x]); return held.value.length > 1 ? `${held.value.length} rows need something before they save` : `Row ${l.n} needs its ${f ? sheetFieldLabel(f).toLowerCase() : 'details'} before it saves` })
const NUMBERS: SheetField[] = ['seats', 'year', 'bigBags', 'childSeats']
const now = (c: FleetCarData) => fleetCarNow(c, props.data)
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex min-h-9 flex-wrap items-center justify-between gap-3">
      <p class="text-sm text-muted">
        {{ data.canEdit ? 'Type in the sheet, or paste rows from Excel or Google Sheets. ' : '' }}Guests never see a number plate until the day of their trip.
      </p>
      <div v-if="dirty" class="flex flex-wrap items-center gap-3">
        <p v-if="needs" class="text-sm font-semibold text-warning" role="status">
          {{ needs }}
        </p>
        <UButton label="Undo" color="neutral" variant="ghost" @click="undo" />
        <UButton :label="ready.length ? ready.length === 1 ? 'Save 1 car' : `Save ${ready.length} cars` : 'Save'" :loading="busy" @click="save" />
      </div>
    </div>
    <UFormField v-if="sold" label="Why does it change?" help="Guests are sold these cars as they are now, so a new type or number of seats asks for two-step sign-in and a reason." class="max-w-xl">
      <UInput v-model="reason" :maxlength="300" autocomplete="off" class="w-full" />
    </UFormField>
    <!-- Nothing typed while it saves, so nothing typed is lost to the answer -->
    <div class="overflow-x-auto rounded-lg border border-accented" :class="{ 'opacity-60': busy }" :inert="busy" tabindex="0" role="region" aria-label="Your cars, as a sheet">
      <table ref="grid" class="w-full border-separate border-spacing-0 bg-default text-sm">
        <thead>
          <tr class="bg-elevated text-left align-bottom [&>*]:border-r [&>*]:border-b [&>*]:border-default [&>*]:p-2 [&>*]:font-semibold">
            <th scope="col">
              <span class="sr-only">Row</span>
            </th>
            <th v-for="f in GRID_FIELDS" :key="f" scope="col" :class="{ 'text-right': NUMBERS.includes(f) }">
              {{ sheetFieldLabel(f) }}
            </th>
            <th scope="col" class="border-r-0">
              Now
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(l, r) in lines" :key="l.key" class="align-top [&>*]:border-r [&>*]:border-b [&>*]:border-default">
            <th scope="row" class="bg-elevated px-2 py-2.5 text-center font-normal text-muted">
              {{ l.n }}
            </th>
            <td v-for="(f, c) in GRID_FIELDS" :key="f" class="p-0" :class="{ 'bg-error/10 outline-2 -outline-offset-2 outline-error': wrong(l, f) }">
              <template v-if="data.canEdit">
                <select v-if="f === 'type' || f === 'airCon'" :value="l.cells[f] ?? (f === 'airCon' && l.row ? 'Yes' : '')" :data-cell="`${r}.${c}`" :aria-label="`${sheetFieldLabel(f)}, row ${l.n}`" :aria-invalid="!!wrong(l, f)" :class="f === 'type' ? 'min-w-24' : 'min-w-16'" class="w-full cursor-pointer appearance-none bg-transparent px-2 py-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary" @change="put(l, f, ($event.target as HTMLSelectElement).value)" @keydown="keys($event, r, c)" @paste="paste($event, r, c)">
                  <option v-if="!l.cells[f]" value="" />
                  <!-- A pasted word that isn't one of ours stays in sight until it is put right -->
                  <option v-else-if="wrong(l, f)" :value="l.cells[f]">
                    {{ l.cells[f] }}
                  </option>
                  <template v-if="f === 'type'">
                    <option v-for="t in data.types" :key="t.key" :value="t.key">
                      {{ t.name }}
                    </option>
                  </template>
                  <template v-else>
                    <option>Yes</option><option>No</option>
                  </template>
                </select>
                <input v-else :value="l.cells[f] ?? ''" :data-cell="`${r}.${c}`" :aria-label="`${sheetFieldLabel(f)}, row ${l.n}`" :aria-invalid="!!wrong(l, f)" :placeholder="r === lines.length - 1 && f === 'seats' && data.cars.length + news.length < 3 ? '14' : undefined" autocomplete="off" :maxlength="120" class="w-full bg-transparent px-2 py-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary" :class="[NUMBERS.includes(f) ? 'min-w-14 text-right tabular-nums' : f === 'plate' ? 'min-w-32 font-semibold' : 'min-w-24']" @change="put(l, f, ($event.target as HTMLInputElement).value)" @keydown="keys($event, r, c)" @paste="paste($event, r, c)">
                <span v-if="wrong(l, f)" class="flex flex-col items-start gap-1.5 px-2 pb-2 text-xs font-semibold text-error">
                  {{ wrong(l, f)!.message }}
                  <UButton v-if="wrong(l, f)!.offer" :label="wrong(l, f)!.offer!.label" size="xs" color="neutral" variant="outline" @click="put(l, f, wrong(l, f)!.offer!.value)" />
                </span>
              </template>
              <span v-else class="block px-2 py-2.5" :class="{ 'text-right': NUMBERS.includes(f) }">{{ f === 'type' ? typeOf(data.types, l.cells.type ?? '').name : l.cells[f] }}</span>
            </td>
            <td class="min-w-36 border-r-0 px-2 py-2">
              <p v-if="refused[l.key]" class="text-xs font-semibold text-error" role="alert">
                {{ refused[l.key] }}
              </p>
              <NuxtLink v-if="l.car" :to="`/admin/${slug}/cars/${l.car.id}`" class="inline-flex items-center gap-1 hover:underline" :aria-label="`Open ${l.car.plate}: ${now(l.car).words}`">
                <UBadge :color="now(l.car).color" variant="subtle" :label="now(l.car).words" /><UIcon name="i-lucide-chevron-right" class="size-4 shrink-0 text-muted" />
              </NuxtLink>
              <span v-if="l.car?.asked" class="block text-xs font-semibold text-warning">A change is waiting for 82Brands</span>
              <UButton v-if="!l.car && l.row" label="Take this row out" size="xs" color="neutral" variant="ghost" @click="drop(l.key)" />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
