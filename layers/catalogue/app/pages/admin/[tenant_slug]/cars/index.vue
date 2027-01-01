<script setup lang="ts">
/**
 * Your cars (#1118, #1119, D527, D529): what guests can choose, drawn as a
 * yard with a bay a car, and every car on the list with what it needs next:
 * cards on a phone, a sheet to type and paste in on a laptop, its prices
 * beside it, and a spreadsheet file on either. docs/manual/97-your-cars.md
 */
import type { FleetGrid, FleetUpload } from '#components'

const slug = computed(() => String(useRoute().params.tenant_slug))
const toast = useToast()
const { data: latest, error, refresh } = await useFetch<FleetData>('/api/org/vehicles', { query: computed(() => ({ slug: slug.value })) })
/** What we last had: a refresh that fails says so, and takes nothing typed with it */
const data = shallowRef(latest.value)
watch(latest, (d) => { if (d) data.value = d })
const now = (c: FleetCarData) => fleetCarNow(c, data.value!)
const to = (c: FleetCarData) => `/admin/${slug.value}/cars/${c.id}`

const tab = ref<'cars' | 'prices'>('cars')
const TABS = [{ value: 'cars', label: 'Cars' }, { value: 'prices', label: 'Prices' }]

// ---- A file, or rows pasted with their headings (#1119)
const source = ref<{ n: number, cells: string[][], more: boolean, name: string } | null>(null)
let opened = 0
const reading = ref(false)
const fileFailed = ref('')
function upload() {
  // The phone's or the computer's own picker, as for photos: the page carries no file field
  const el = document.createElement('input')
  el.type = 'file'
  el.accept = '.xlsx,.csv,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  el.hidden = true
  el.addEventListener('change', () => { const f = el.files?.[0]; el.remove(); if (f) void read(f) })
  el.addEventListener('cancel', () => el.remove())
  document.body.append(el)
  el.click()
}
async function read(file: File) {
  reading.value = true
  fileFailed.value = ''
  // A part of its own: no other page has it
  const { readSheetFile, SheetFileError } = await import('../../../../lib/fleetFile')
  try { source.value = { n: ++opened, ...await readSheetFile(file, { rows: data.value!.limits.sheetRows, mb: data.value!.limits.sheetMb }), name: file.name } }
  catch (e) { fileFailed.value = e instanceof SheetFileError ? e.message : 'We couldn\'t read that file. Save it again as .xlsx or .csv, or copy the rows and paste them in.' }
  finally { reading.value = false }
}
/** Our sheet, with their cars already in it: change it, upload it, and only what changed is saved */
async function ourSheet() {
  const d = data.value!
  const { writeSheetFile } = await import('../../../../lib/fleetFile')
  const rows = d.cars.length ? fleetListed(d.cars).map(c => rowFor(c, d.types)) : exampleRows(d.types, d.area ?? d.areas.cities[0] ?? '')
  const url = URL.createObjectURL(new Blob([writeSheetFile([OUR_COLUMNS.map(c => c.heading), ...rows]).slice().buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: `${slug.value}-cars.xlsx` })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  if (!d.cars.length) toast.add({ title: 'Our sheet is in your downloads', description: 'Write over the two examples, then upload it here.', color: 'success' })
}
const pasted = (cells: string[][]) => { const most = data.value!.limits.sheetRows; source.value = { n: ++opened, cells: cells.slice(0, most + 1), more: cells.length > most + 1, name: 'What you pasted' } }

const grid = useTemplateRef<InstanceType<typeof FleetGrid>>('grid')
const sheet = useTemplateRef<InstanceType<typeof FleetUpload>>('sheet')
const unsaved = computed(() => !!(grid.value?.dirty || sheet.value?.dirty))
onBeforeRouteLeave(() => !unsaved.value || confirm('Leave without saving these cars?'))
useEventListener('beforeunload', (e) => { if (unsaved.value) e.preventDefault() })
function close() {
  if (sheet.value?.dirty && !confirm('Leave without saving these cars?')) return
  source.value = null
}
</script>

<template>
  <UDashboardPanel id="cars">
    <template #header>
      <UDashboardNavbar title="Your cars">
        <template #leading>
          <UDashboardSidebarCollapse />
          <UButton v-if="source" icon="i-lucide-chevron-left" color="neutral" variant="ghost" aria-label="Back to your cars" @click="close" />
        </template>
        <template #right>
          <HelpButton />
          <template v-if="data?.canEdit && !source">
            <UButton icon="i-lucide-download" label="Get our sheet" color="neutral" variant="outline" class="hidden lg:inline-flex" @click="ourSheet" />
            <UButton icon="i-lucide-upload" label="Upload a file" color="neutral" variant="outline" class="hidden lg:inline-flex" :loading="reading" @click="upload" />
            <UButton v-if="data.cars.length" :to="`/admin/${slug}/cars/new`" icon="i-lucide-plus" label="Add a car" class="lg:hidden" />
          </template>
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <UAlert v-if="error" :color="error.statusCode === 404 ? 'neutral' : 'error'" variant="subtle" :title="error.statusCode === 404 ? 'No cars here' : 'Could not load your cars'" :description="error.statusCode === 404 ? 'Only a host or a partner keeps a list of cars.' : data ? 'This is how it was last. Anything you typed is still here.' : undefined" :actions="error.statusCode === 404 ? [] : [{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: () => refresh() }]" />
      <p v-if="fileFailed" class="text-sm font-semibold text-error" role="alert">
        {{ fileFailed }}
      </p>
      <LazyFleetUpload v-if="data && source" ref="sheet" :key="source.n" :data="data" :slug="slug" :source="source" :refresh="refresh" @done="source = null" @another="upload" />
      <!-- Kept while a file is open over it, so what was typed in the sheet is there after -->
      <div v-if="data" v-show="!source" class="flex flex-col gap-8">
        <div v-if="!data.cars.length" class="flex max-w-xl flex-col items-start gap-4">
        <h1 class="text-xl font-semibold text-highlighted">
          Add your first car
        </h1>
        <p class="text-muted">
          Say what it is, what it costs, and add its insurance and roadworthy certificate. {{ data.ownYes ? 'It can go as soon as its papers are in.' : '82Brands checks the papers, then it can go.' }}
        </p>
        <div v-if="data.canEdit" class="flex flex-wrap gap-2">
          <UButton :to="`/admin/${slug}/cars/new`" icon="i-lucide-plus" label="Add a car" size="lg" />
          <UButton icon="i-lucide-upload" label="Upload a spreadsheet" color="neutral" variant="outline" size="lg" :loading="reading" @click="upload" />
        </div>
        <p v-if="data.canEdit" class="text-sm text-muted">
          Any .xlsx or .csv will do, with your own column names. Or <button type="button" class="font-medium text-primary underline" @click="ourSheet">get our sheet</button> to fill in.
        </p>
        <p v-if="!data.canEdit" class="text-sm">
          Your owners and admins can add cars.
        </p>
        </div>
        <section v-else class="flex flex-col gap-3" aria-labelledby="yard">
          <div>
            <h2 id="yard" class="font-semibold text-highlighted">
              What guests can choose
            </h2>
            <p class="text-sm text-muted">
              Cars of the same type, seats and price are one choice. One off the road, or with a paper out of date, isn't offered.
            </p>
          </div>
          <FleetYard :choices="data.choices" :types="data.types" />
        </section>

        <!-- On a phone a car is a card that opens its own form; a sheet needs a laptop's width -->
        <section v-if="data.canEdit || data.cars.length" class="hidden flex-col gap-4 lg:flex" aria-label="Every car">
          <UTabs v-if="data.cars.length" v-model="tab" :items="TABS" :content="false" class="w-56" />
          <FleetGrid v-show="tab === 'cars' || !data.cars.length" ref="grid" :data="data" :slug="slug" :refresh="refresh" @pasted="pasted" />
          <LazyFleetPrices v-if="tab === 'prices' && data.cars.length" :data="data" :slug="slug" @saved="refresh()" />
        </section>
        <section v-if="data.cars.length" class="flex flex-col gap-3 lg:hidden" aria-labelledby="every-car">
          <div>
            <h2 id="every-car" class="font-semibold text-highlighted">
              Every car
            </h2>
            <p class="text-sm text-muted">
              Guests never see a number plate until the day of their trip.
            </p>
          </div>
          <ul class="flex flex-col overflow-hidden rounded-xl border border-default">
            <li v-for="c in data.cars" :key="c.id" class="border-t border-default first:border-t-0">
              <NuxtLink :to="to(c)" class="flex min-h-16 items-center gap-3 bg-default p-4">
                <span class="min-w-0 flex-1">
                  <b class="block text-highlighted">{{ c.plate }}</b>
                  <span class="block text-sm text-muted">{{ fleetCarName(c) }}, {{ c.seats }} seats</span>
                  <span class="block text-sm text-muted">{{ carPriceWords(c.price) }}</span>
                  <span v-if="c.asked" class="block text-sm text-warning">A change is waiting for 82Brands</span>
                  <span class="block text-sm font-semibold" :class="{ 'text-success': now(c).color === 'success', 'text-warning': now(c).color === 'warning', 'text-error': now(c).color === 'error', 'text-muted': now(c).color === 'neutral' }">{{ now(c).words }}</span>
                </span>
                <UIcon name="i-lucide-chevron-right" class="size-5 shrink-0 text-muted" />
              </NuxtLink>
            </li>
          </ul>
          <UButton v-if="data.canEdit" icon="i-lucide-upload" label="Upload a spreadsheet" color="neutral" variant="outline" size="lg" block :loading="reading" @click="upload" />
        </section>
      </div>
    </template>
  </UDashboardPanel>
</template>
