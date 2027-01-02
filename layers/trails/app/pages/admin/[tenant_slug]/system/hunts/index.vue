<script setup lang="ts">
/**
 * System → Hunts (#934, D383, D386): open a hunt from a finished trail, for
 * one group's shared plan or for a public hunt's ticket holders (#1336), print its cards, see how it's going and call it off.
 * What still stops it being opened is asked of the server as the form
 * changes, so the button never surprises. Sys-admins only (the server's
 * System guard refuses everyone else, D27). docs/manual/39-go-hunts.md
 */
import { HUNT_CHECKS, TEAMS_MAX, TEAMS_MIN } from '../../../../../../shared/utils/hunt'
import type { HuntRules } from '../../../../../../shared/utils/huntRules'
import type { HuntForAdmin, HuntTrail } from '../../../../../../server/utils/huntData'

const toast = useToast()
const route = useRoute()
const { data, refresh } = await useFetch<{ hunts: HuntForAdmin[], trails: HuntTrail[], rules: HuntRules, tickets: Array<{ id: string, product: string, title: string, when: string, sold: number, prize: string | null }> }>('/api/admin/hunts')
const trails = computed(() => (data.value?.trails ?? []).map(t => ({ value: t.id, label: `${t.title} · ${t.host} · ${t.treasures.length} treasures${t.published ? '' : ' · not published'}` })))

/** Who it is for: a group's plan, or the ticket holders of a public hunt that is going ahead. From By the ticket, the one chosen there */
const tickets = computed(() => data.value?.tickets ?? [])
const f = reactive({ for: 'plan' as 'plan' | 'ticket', ticket: '', trail: '', plan: '', title: '', date: '', from: '10:00', to: '12:00', teams: 2, prize: '', keepAway: '', crossing: '' as '' | 'none' | 'marshal', crossingMarshal: '', marshals: [{ name: '', phone: '' }], uses: [] as string[], checks: [] as string[] })
const trail = computed(() => data.value?.trails.find(t => t.id === f.trail) ?? null)
watch(trail, (t) => {
  f.uses = (t?.treasures ?? []).filter(x => !x.byWater).map(x => x.id)
  if (t && !f.title) f.title = t.title
})
const sale = computed(() => f.for === 'ticket' ? tickets.value.find(t => t.id === f.ticket) ?? null : null)
watch(sale, (t) => {
  if (!t) return
  // Its trail, day and times are the ticket's: what people paid for
  f.trail = t.product
  f.title = t.title
  f.prize = t.prize ?? ''
  f.teams = Math.min(TEAMS_MAX, Math.max(TEAMS_MIN, Math.ceil(t.sold / (data.value?.rules.teamPeople ?? 4))))
})
onMounted(() => {
  const asked = tickets.value.find(t => t.id === route.query.ticket)
  if (asked) Object.assign(f, { for: 'ticket', ticket: asked.id })
})
const toggle = (list: string[], v: string, on: boolean | 'indeterminate') => on ? [...new Set([...list, v])] : list.filter(x => x !== v)
const ask = computed(() => ({
  trail: f.trail,
  plan: f.for === 'plan' ? f.plan : '',
  ticket: sale.value?.id ?? null,
  uses: f.uses,
  title: f.title,
  date: f.date,
  from: f.from,
  to: f.to,
  teams: Number(f.teams) || 0,
  marshals: f.marshals.filter(m => m.name.trim() || m.phone.trim()),
  crossing: f.crossing === 'none' ? { none: true as const } : f.crossing === 'marshal' ? { marshal: f.crossingMarshal } : null,
  keepAway: f.keepAway,
  prize: f.prize,
  checks: f.checks
}))

/** Who can stand at a crossing: one of the marshals above, whose number the players have */
const marshalNames = computed(() => [...new Set(f.marshals.map(m => m.name.replace(/\s+/g, ' ').trim()).filter(n => n.length >= 2))])
watch(marshalNames, (n) => { if (!n.includes(f.crossingMarshal)) f.crossingMarshal = '' })

const blockers = ref<string[] | null>(null)
const people = ref(0)
const problem = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
let asked = 0
watch(ask, () => {
  clearTimeout(timer)
  blockers.value = null
  if (!f.trail || (f.for === 'ticket' && !sale.value)) return
  timer = setTimeout(async () => {
    const mine = ++asked
    try {
      const r = await $fetch<{ blockers: string[], people: number }>('/api/admin/hunts/check', { method: 'POST', body: ask.value })
      if (mine !== asked) return
      blockers.value = r.blockers
      people.value = r.people
      problem.value = ''
    }
    catch (e) {
      if (mine === asked) problem.value = asApiError(e)?.data?.statusMessage ?? 'Could not check it'
    }
  }, 350)
}, { deep: true })

const opening = ref(false)
async function open() {
  opening.value = true
  try {
    const { id } = await $fetch<{ id: string }>('/api/admin/hunts', { method: 'POST', body: ask.value })
    toast.add({ title: 'The hunt is open', description: sale.value ? 'Print its cards next. Ticket holders find the lobby on their booking\'s page.' : 'Print its cards next. The group finds it on their plan\'s page.', color: 'success' })
    await navigateTo(`${route.path.replace(/\/$/, '')}/${id}`)
  }
  catch (e) {
    const d = asApiError(e)?.data as { statusMessage?: string, data?: { blockers?: string[] } } | undefined
    if (d?.data?.blockers) blockers.value = d.data.blockers
    toast.add({ title: d?.statusMessage ?? 'Could not open it', color: 'error' })
  }
  opening.value = false
}

const stopping = ref<HuntForAdmin | null>(null)
const reason = ref('')
const stopBusy = ref(false)
async function stop() {
  if (!stopping.value) return
  stopBusy.value = true
  try {
    await $fetch(`/api/admin/hunts/${stopping.value.id}/stop`, { method: 'POST', body: { reason: reason.value } })
    toast.add({ title: 'Called off', description: 'Phones with the hunt open see it within 15 seconds. Call the marshals now: a phone in a pocket shows nothing.', color: 'success' })
    stopping.value = null
    reason.value = ''
    await refresh()
  }
  catch (e) {
    toast.add({ title: asApiError(e)?.data?.statusMessage ?? 'Could not call it off', color: 'error' })
  }
  stopBusy.value = false
}
const STATES = { soon: { label: 'Not started', color: 'info' }, on: { label: 'On now', color: 'success' }, over: { label: 'Over', color: 'neutral' }, off: { label: 'Called off', color: 'warning' } } as const
const when = (h: HuntForAdmin) => `${formatDate(new Date(h.startsAt), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}, ${h.startsAt.slice(11, 16)} to ${h.endsAt.slice(11, 16)}`
</script>

<template>
  <div class="space-y-6 p-4 sm:p-6">
    <div>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h1 class="text-xl font-semibold text-highlighted">Hunts</h1>
        <div class="flex gap-2">
          <UButton label="By the ticket" icon="i-lucide-ticket" color="neutral" variant="outline" :to="`${route.path.replace(/\/$/, '')}/tickets`" />
          <UButton label="Sponsors" icon="i-lucide-handshake" color="neutral" variant="outline" :to="`${route.path.replace(/\/$/, '')}/sponsors`" />
        </div>
      </div>
      <p class="max-w-3xl text-sm text-muted">
        A treasure hunt on foot, for one group's teams or for everyone with a ticket to a public one. It is made from a trail, published or not; only its players see it, and never where a treasure is on a map. Each treasure has a card with a word: a team types the word and the find is timed here.
      </p>
    </div>

    <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <UCard>
        <template #header><h2 class="font-semibold">Open a hunt</h2></template>
        <p v-if="!trails.length" class="text-sm text-muted">Write a trail on foot first: Catalogue, a product, Treasure trail. It needn't be published.</p>
        <div v-else class="space-y-4">
          <UFormField v-if="tickets.length" label="Who plays">
            <URadioGroup v-model="f.for" :items="[{ value: 'plan', label: 'One group, from its shared plan' }, { value: 'ticket', label: 'Everyone with a ticket to a public hunt' }]" />
          </UFormField>
          <UFormField v-if="f.for === 'ticket'" label="The public hunt" help="One that is going ahead. Its trail, its day and its times are what people paid for.">
            <USelect v-model="f.ticket" :items="tickets.map(t => ({ value: t.id, label: `${t.title} · ${t.when} · ${t.sold} players` }))" placeholder="Choose a hunt" class="w-full" />
          </UFormField>
          <UFormField v-else label="From this trail"><USelect v-model="f.trail" :items="trails" placeholder="Choose a trail" class="w-full" /></UFormField>
          <UAlert v-if="trail?.published" color="warning" variant="subtle" icon="i-lucide-eye" title="This trail is published" description="Its page shows anyone exactly where each treasure is, so a player could look them up. Use one that isn't published." />
          <fieldset v-if="trail">
            <legend class="mb-2 text-sm font-medium">Its treasures</legend>
            <div class="space-y-2">
              <UCheckbox v-for="t in trail.treasures.filter(x => !x.byWater)" :key="t.id" :model-value="f.uses.includes(t.id)" :label="t.name" :description="t.hint" @update:model-value="v => f.uses = toggle(f.uses, t.id, v)" />
              <p v-for="t in trail.treasures.filter(x => x.byWater)" :key="t.id" class="text-sm text-muted">{{ t.name }}: by the water, never in a hunt</p>
            </div>
          </fieldset>
          <UFormField label="The hunt's name"><UInput v-model="f.title" maxlength="60" class="w-full" /></UFormField>
          <UFormField v-if="f.for === 'plan'" label="The group's shared plan" help="Paste its link, or the code at the end of it. Its members are the players."><UInput v-model="f.plan" placeholder="https://…/g/…" class="w-full" /></UFormField>
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <template v-if="f.for === 'plan'">
              <UFormField label="Day"><UInput v-model="f.date" type="date" class="w-full" /></UFormField>
              <UFormField label="Starts"><UInput v-model="f.from" type="time" class="w-full" /></UFormField>
              <UFormField label="Ends"><UInput v-model="f.to" type="time" class="w-full" /></UFormField>
            </template>
            <UFormField label="Teams"><UInputNumber v-model="f.teams" :min="TEAMS_MIN" :max="TEAMS_MAX" class="w-full" /></UFormField>
          </div>
          <fieldset class="space-y-2">
            <legend class="text-sm font-medium">Marshals on the day</legend>
            <p class="text-sm text-muted">One for every {{ data?.rules.peoplePerMarshal }} people. The players see the names and can call the numbers until it ends.</p>
            <div v-for="(m, i) in f.marshals" :key="i" class="flex gap-2">
              <UInput v-model="m.name" placeholder="Name" :aria-label="`Marshal ${i + 1}'s name`" maxlength="40" class="min-w-0 flex-1" />
              <UInput v-model="m.phone" type="tel" placeholder="024 123 4567" :aria-label="`Marshal ${i + 1}'s phone`" maxlength="24" class="min-w-0 flex-1" />
              <UButton icon="i-lucide-x" color="neutral" variant="ghost" :aria-label="`Remove marshal ${i + 1}`" :disabled="f.marshals.length === 1" @click="f.marshals.splice(i, 1)" />
            </div>
            <UButton label="Another marshal" icon="i-lucide-plus" color="neutral" variant="outline" size="sm" :disabled="f.marshals.length >= 12" @click="f.marshals.push({ name: '', phone: '' })" />
          </fieldset>
          <UFormField label="Does anyone cross a road or a drive between treasures?">
            <URadioGroup v-model="f.crossing" :items="[{ value: 'none', label: 'No, not at any point' }, { value: 'marshal', label: 'Yes, and a marshal stands there the whole time' }]" />
          </UFormField>
          <UFormField v-if="f.crossing === 'marshal'" label="Who stands at the crossing" help="One of the marshals above. They stay there, so they don't count for the people."><USelect v-model="f.crossingMarshal" :items="marshalNames" placeholder="Choose a marshal" class="w-full" /></UFormField>
          <UFormField label="Where must nobody go?" hint="Optional" help="Every player reads it before they start and while they play."><UInput v-model="f.keepAway" maxlength="160" placeholder="The main road at the front, and the well" class="w-full" /></UFormField>
          <UFormField label="The prize, in your words" hint="Optional"><UInput v-model="f.prize" maxlength="120" placeholder="Lunch for the winning team" class="w-full" /></UFormField>
          <fieldset class="space-y-2">
            <legend class="text-sm font-medium">Say yes to these</legend>
            <UCheckbox v-for="c in HUNT_CHECKS" :key="c.key" :model-value="f.checks.includes(c.key)" :label="c.label" @update:model-value="v => f.checks = toggle(f.checks, c.key, v)" />
          </fieldset>
        </div>
      </UCard>

      <UCard class="self-start lg:sticky lg:top-4">
        <template #header><h2 class="font-semibold">Before it can open</h2></template>
        <div role="status">
          <p v-if="problem" class="text-sm text-error">{{ problem }}</p>
          <p v-else-if="!f.trail || (f.for === 'ticket' && !sale)" class="text-sm text-muted">Choose {{ f.for === 'ticket' ? 'a hunt' : 'a trail' }} to begin.</p>
          <p v-else-if="!blockers" class="text-sm text-muted">Checking…</p>
          <template v-else>
            <p v-if="people" class="mb-2 text-sm text-muted">{{ people }} people {{ sale ? 'have a ticket, or are paying for one now' : 'on the plan' }}.</p>
            <p v-if="sale" class="mb-2 text-sm text-muted">Once it is open, no more can buy than its teams hold and its marshals look after.</p>
            <ul v-if="blockers.length" class="space-y-2 text-sm">
              <li v-for="b in blockers" :key="b" class="flex gap-2"><UIcon name="i-lucide-circle-dashed" class="mt-0.5 shrink-0" />{{ b }}</li>
            </ul>
            <p v-else class="flex gap-2 text-sm"><UIcon name="i-lucide-circle-check" class="mt-0.5 shrink-0 text-success" />Nothing in the way.</p>
          </template>
        </div>
        <template #footer><UButton block label="Open the hunt" :loading="opening" :disabled="!blockers || blockers.length > 0" @click="open" /></template>
      </UCard>
    </div>

    <section class="space-y-3" aria-labelledby="hunts-h">
      <h2 id="hunts-h" class="font-semibold">Hunts so far</h2>
      <p v-if="!data?.hunts.length" class="text-sm text-muted">None yet.</p>
      <UCard v-for="h in data?.hunts" :key="h.id">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="font-medium text-highlighted">{{ h.title }} <UBadge :label="STATES[h.state].label" :color="STATES[h.state].color" variant="subtle" class="ml-1" /></p>
            <p class="text-sm text-muted">{{ when(h) }} · <NuxtLink v-if="h.planCode" :to="`/g/${h.planCode}`" class="underline">the group's plan</NuxtLink><template v-else>by the ticket, {{ h.plan }}</template><template v-if="h.marshals.length"> · with {{ h.marshals.join(', ') }}</template></p>
            <p v-if="h.stoppedReason" class="text-sm">Why: {{ h.stoppedReason }}</p>
            <ul class="mt-2 text-sm">
              <li v-for="t in h.teams" :key="t.name">{{ t.name }}: {{ t.people }} in it, <template v-if="t.coming">{{ t.coming }} still to come, </template>{{ t.ready }} ready, {{ t.finds }} of {{ h.total }} found</li>
            </ul>
          </div>
          <div class="flex gap-2">
            <UButton label="Cards" icon="i-lucide-printer" color="neutral" variant="outline" :to="`${route.path.replace(/\/$/, '')}/${h.id}`" />
            <UButton v-if="h.state === 'soon' || h.state === 'on'" label="Call it off" color="error" variant="outline" @click="stopping = h" />
          </div>
        </div>
      </UCard>
    </section>

    <UModal :open="!!stopping" :title="`Call off ${stopping?.title ?? 'the hunt'}?`" description="It ends for every team at once and can't be started again. Call the marshals first: only phones with the hunt open will show it." @update:open="v => { if (!v) stopping = null }">
      <template #body><UFormField label="Why"><UInput v-model="reason" maxlength="160" placeholder="Rain is coming: meet at the gate" class="w-full" /></UFormField></template>
      <template #footer>
        <UButton label="Call it off" color="error" :loading="stopBusy" :disabled="reason.trim().length < 5" @click="stop" />
        <UButton label="Keep it" color="neutral" variant="ghost" @click="stopping = null" />
      </template>
    </UModal>
  </div>
</template>
