<script setup lang="ts">
/**
 * Days and times of one product (#745, D325): the partner changes when it
 * runs and closes dates itself. Live at once; the host is told. What is
 * already booked stays, and is listed so the partner sees it before and
 * after. docs/manual/34-your-experiences.md
 */
import { LISTING_WEEKDAYS } from '../../../../../../../shared/utils/partnerListing'
import { CLOSE_DATES_MAX, PARTNER_RULES_MAX } from '../../../../../../../shared/utils/partnerSchedule'
import { whenItRuns } from '../../../../../../../shared/utils/scheduleRules'
import { fetchProblem } from '../../../../../../../../booking/shared/utils/staff'

interface Rule { id: string | null, days: number[], times: string[], places: number | null, from: string | null, until: string | null }
interface View {
  canEdit: boolean, daysAreMine: boolean, version: string, kept?: number
  product: { id: string, name: string, host: string, priceBasis: string }
  rules: Rule[], closed: { id: string, date: string, byYou: boolean }[], booked: { date: string, time: string, places: number, closed: boolean }[]
}

const route = useRoute()
const slug = computed(() => String(route.params.tenant_slug))
const at = computed(() => `/api/partner/${slug.value}/products/${route.params.id}`)
const toast = useToast()
const { data, error } = await useFetch<View>(() => `${at.value}/schedule`)
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const today = new Date().toISOString().slice(0, 10)

// Times as typed; the server gets HH:MM. `key` keeps each set's boxes its own while sets come and go
let keys = 0
interface Row { key: number, id: string | null, days: number[], times: string, allDay: boolean, places: number | null, from: string | null, until: string | null }
const rows = ref<Row[]>([])
const fill = () => { rows.value = (data.value?.rules ?? []).map(r => ({ key: ++keys, id: r.id, days: [...r.days], times: r.times.join(', '), allDay: !r.times.length, places: r.places, from: r.from, until: r.until })) }
fill()
const TIME = /^([01]?\d|2[0-3]):[0-5]\d$/
const typed = (r: Row) => r.times.split(/[,\s]+/).filter(Boolean)
const badTime = (r: Row) => typed(r).find(t => !TIME.test(t))
const sent = computed(() => rows.value.map(r => ({ id: r.id, days: [...r.days].sort(), times: [...new Set(typed(r).map(t => t.padStart(5, '0')))].sort() })))
const changed = computed(() => JSON.stringify(sent.value) !== JSON.stringify((data.value?.rules ?? []).map(r => ({ id: r.id, days: [...r.days].sort(), times: [...r.times].sort() }))))
const editable = computed(() => !!data.value?.canEdit && data.value.daysAreMine && data.value.rules.length > 0)
const toggle = (r: Row, d: number, on: boolean) => { r.days = on ? [...new Set([...r.days, d])] : r.days.filter(x => x !== d) }
const add = () => { rows.value.push({ key: ++keys, id: null, days: [], times: '', allDay: false, places: null, from: null, until: null }) }

const busy = ref('')
const problem = reactive({ days: '', dates: '' })
const keptWords = (n?: number) => n ? `${n} ${n === 1 ? 'departure' : 'departures'} already booked ${n === 1 ? 'stays' : 'stay'} as booked. ` : ''
async function run(what: string, where: 'days' | 'dates', fn: () => Promise<View>, done: (v: View) => { title: string, description?: string }) {
  busy.value = what
  problem[where] = ''
  try {
    const v = await fn()
    data.value = v
    if (where === 'days') fill()
    toast.add({ ...done(v), color: 'success' })
  }
  catch (e) {
    problem[where] = fetchProblem(e).message
  }
  finally {
    busy.value = ''
  }
}
function save() {
  const bad = rows.value.map(badTime).find(Boolean)
  if (bad) {
    problem.days = `"${bad}" isn't a time. Write it like 09:30.`
    return
  }
  return run('days', 'days', () => $fetch<View>(`${at.value}/schedule`, { method: 'PUT', body: { version: data.value!.version, rules: sent.value } }), v => ({ title: 'Saved. Guests see it now', description: `${keptWords(v.kept)}${v.product.host} has been told.` }))
}
const from = ref('')
const to = ref('')
const close = () => run('close', 'dates', () => $fetch<View>(`${at.value}/closed`, { method: 'POST', body: { from: from.value, to: to.value || from.value } }), (v) => {
  from.value = ''
  to.value = ''
  return { title: 'Closed', description: `${keptWords(v.kept)}${v.product.host} has been told.` }
})
const open = (id: string) => run(id, 'dates', () => $fetch<View>(`${at.value}/closed/${id}`, { method: 'DELETE' }), v => ({ title: 'Open again', description: `${v.product.host} has been told.` }))
const placesWord = (n: number) => data.value?.product.priceBasis === 'group' ? n === 1 ? 'group' : 'groups' : n === 1 ? 'guest' : 'guests'
</script>

<template>
  <UDashboardPanel id="partner-days">
    <template #header>
      <UDashboardNavbar title="Days and times">
        <template #leading>
          <UButton icon="i-lucide-arrow-left" color="neutral" variant="ghost" :to="`/admin/${slug}/partner/experiences`" aria-label="Back to your experiences" />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="error.statusCode === 404 ? 'You can\'t change the days of this one' : 'Could not load it'" description="Go back to your experiences and open it again, or ask your host." />
      <div v-else-if="data" class="flex max-w-xl flex-col gap-8 pb-10">
        <header>
          <h2 class="break-words text-lg font-semibold text-highlighted">
            {{ data.product.name }}
          </h2>
          <p class="text-sm text-muted">
            What you change here is live at once, and {{ data.product.host }} is told. Anything already booked stays as it was booked.
          </p>
        </header>

        <section class="flex flex-col gap-4" aria-labelledby="when">
          <h3 id="when" class="font-medium">
            When you run it
          </h3>
          <p v-if="!data.rules.length" class="text-sm">
            No days yet. Your host sets the first ones, because they say how many guests each time takes.
          </p>
          <template v-else-if="!editable">
            <ul class="flex flex-col gap-1 text-sm">
              <li v-for="r in data.rules" :key="r.id!">
                {{ whenItRuns({ daysOfWeek: r.days, startTimes: r.times }) }}<template v-if="r.from">, from {{ day(r.from) }}</template><template v-if="r.until">, until {{ day(r.until) }}</template>
              </li>
            </ul>
            <p class="text-sm text-muted">
              {{ data.daysAreMine ? 'Your owners and admins can change these.' : `${data.product.host} sets the days and times. Message them to change yours.` }}
            </p>
          </template>
          <form v-else class="flex flex-col gap-4" @submit.prevent="save">
            <div v-for="(r, i) in rows" :key="r.key" class="flex flex-col gap-3 rounded-xl border border-default p-4">
              <!-- Not a UFormField: it gives every box inside it one id, so each day's words would tick the first -->
              <fieldset>
                <legend class="mb-2 text-sm font-medium">
                  {{ rows.length > 1 ? `Days, set ${i + 1}` : 'Days' }}
                </legend>
                <div class="flex flex-wrap gap-x-5 gap-y-2">
                  <UCheckbox v-for="d in [1, 2, 3, 4, 5, 6, 0]" :key="d" :model-value="r.days.includes(d)" :label="LISTING_WEEKDAYS[d]" @update:model-value="v => toggle(r, d, v === true)" />
                </div>
              </fieldset>
              <UFormField :label="rows.length > 1 ? `Start times, set ${i + 1}` : 'Start times'" :name="`times-${r.key}`" :help="r.allDay ? 'Empty means any time that day. Or like 09:00, 14:30' : 'Like 09:00, 14:30'" :error="badTime(r) ? `&quot;${badTime(r)}&quot; isn't a time. Write it like 09:30.` : undefined">
                <UInput v-model="r.times" class="w-full" />
              </UFormField>
              <p class="text-sm text-muted">
                <template v-if="r.places">
                  {{ r.places }} {{ placesWord(r.places) }} each time; your host sets this.
                </template>
                <template v-else>
                  Takes as many as your first set, from today.
                </template>
                <template v-if="r.from">
                  From {{ day(r.from) }}.
                </template>
                <template v-if="r.until">
                  Until {{ day(r.until) }}.
                </template>
              </p>
              <UButton v-if="rows.length > 1" label="Take this set off" color="neutral" variant="ghost" class="self-start" :aria-label="`Take this set off: set ${i + 1}`" @click="rows.splice(i, 1)" />
            </div>
            <UButton v-if="rows.length < PARTNER_RULES_MAX" icon="i-lucide-plus" label="Other days at other times" color="neutral" variant="outline" class="self-start" @click="add" />
            <p v-if="problem.days" class="text-sm text-error" role="alert">
              {{ problem.days }}
            </p>
            <div class="flex flex-wrap gap-2">
              <UButton type="submit" label="Save days and times" :disabled="!changed || !!busy" :loading="busy === 'days'" />
              <UButton v-if="changed" label="Undo" color="neutral" variant="ghost" :disabled="!!busy" @click="fill(); problem.days = ''" />
            </div>
          </form>
        </section>

        <section class="flex flex-col gap-4" aria-labelledby="closed">
          <h3 id="closed" class="font-medium">
            Closed dates
          </h3>
          <form v-if="data.canEdit" class="flex flex-col gap-3" @submit.prevent="close">
            <div class="grid gap-3 sm:grid-cols-2">
              <UFormField label="First day closed" name="close-from">
                <UInput v-model="from" type="date" :min="today" class="w-full" />
              </UFormField>
              <UFormField label="Last day closed" name="close-to" :help="`Empty for one day; up to ${CLOSE_DATES_MAX} days`">
                <UInput v-model="to" type="date" :min="from || today" class="w-full" />
              </UFormField>
            </div>
            <UButton type="submit" label="Close" class="self-start" :disabled="!from || !!busy" :loading="busy === 'close'" />
          </form>
          <p v-if="problem.dates" class="text-sm text-error" role="alert">
            {{ problem.dates }}
          </p>
          <ul v-if="data.closed.length" class="divide-y divide-default rounded-xl border border-default">
            <li v-for="c in data.closed" :key="c.id" class="flex items-center justify-between gap-3 px-4 py-2 text-sm">
              <span>{{ day(c.date) }}<span v-if="!c.byYou" class="text-muted">, closed by your host</span></span>
              <UButton v-if="c.byYou && data.canEdit" label="Open again" size="sm" color="neutral" variant="outline" :aria-label="`Open again: ${day(c.date)}`" :loading="busy === c.id" :disabled="!!busy" @click="open(c.id)" />
            </li>
          </ul>
          <p v-else class="text-sm text-muted">
            No closed dates.
          </p>
        </section>

        <section v-if="data.booked.length" class="flex flex-col gap-3" aria-labelledby="booked">
          <h3 id="booked" class="font-medium">
            Already booked
          </h3>
          <p class="text-sm text-muted">
            These go ahead whatever you change here. If you can't do one, tell your host.
          </p>
          <ul class="divide-y divide-default rounded-xl border border-default">
            <li v-for="b in data.booked" :key="b.date + b.time" class="flex items-center justify-between gap-3 px-4 py-2 text-sm">
              <span>{{ day(b.date) }}<template v-if="b.time">, {{ b.time }}</template><span v-if="b.closed" class="text-muted">, closed to anyone new</span></span>
              <span class="shrink-0 tabular-nums">{{ b.places }} {{ placesWord(b.places) }}</span>
            </li>
          </ul>
        </section>
      </div>
    </template>
  </UDashboardPanel>
</template>
