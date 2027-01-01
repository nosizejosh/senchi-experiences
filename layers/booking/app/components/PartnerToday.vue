<script setup lang="ts">
/**
 * Today on a partner's Home (#132, D205; canvas "Trip companion (#132)",
 * partner side): each of today's stops with the taps the guest sees. A
 * transfer has On my way (with the minutes they choose), Here and Picked
 * up; any other stop Guests arrived, Boarding and Back. The last tap can be
 * undone for 2 minutes. A pick-up shows the lead guest's name and phone
 * only from 2 hours before to 2 hours after, on a tap, and each view is
 * kept. docs/manual/23-partners.md, "On the day".
 */
import { ETA_CHOICES, statusLabel, type EventKind, type PartnerKind } from '../../shared/utils/liveDay'
import { SURPRISE_PARTNER_NOTE, unitsText } from '../../shared/utils/partnerPortal'
import { shortDay } from '../../shared/utils/shortDay'
import { fetchProblem } from '../../shared/utils/staff'

export interface TodayStop {
  lineId: string, code: string, label: string, onDate: string, startTime: string, units: number | null, unitLabel: string | null, transfer: boolean
  /** An airport pick-up's flight (#540) */
  arrival?: { flight: string, at: string, people: number, childSeats: number, bags: number, out?: true, nextDay?: true } | null
  taps: PartnerKind[]
  latest: { kind: EventKind, minutes: number | null, at: string, source: 'partner' | 'guest' } | null
  undo: { id: string, until: string } | null
  contactOpen: boolean
  surprise: boolean
}

const props = defineProps<{ slug: string, stops: TodayStop[], canAnswer: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()

const TAP_LABEL: Record<PartnerKind, string> = { on_my_way: 'On my way', here: 'I\'ve arrived', picked_up: 'Picked up', guests_arrived: 'Guests arrived', boarding: 'Boarding', back: 'Back' }
const eta = reactive<Record<string, number>>({})
const busy = ref<string | null>(null)
const contact = reactive<Record<string, { firstName: string, phone: string | null }>>({})
const now = ref(Date.now())
let tick: ReturnType<typeof setInterval> | undefined
onMounted(() => { tick = setInterval(() => { now.value = Date.now() }, 10_000) })
onBeforeUnmount(() => clearInterval(tick))

const clock = (iso: string) => new Date(iso).toISOString().slice(11, 16)
const said = (s: TodayStop) => {
  if (!s.latest) return 'No tap yet. The guest sees the plan\'s time.'
  const who = s.latest.source === 'guest' ? 'The guest checked in' : statusLabel(s.latest.kind, s.latest.minutes)
  return `${who} · ${clock(s.latest.at)}`
}
/** The next tap to offer first: the one after the last, else the first */
const nextTap = (s: TodayStop): PartnerKind => {
  // The guest checking in counts as Guests arrived: Boarding comes next
  const kind = s.latest?.kind === 'checked_in' ? 'guests_arrived' : s.latest?.kind
  const i = kind ? s.taps.indexOf(kind as PartnerKind) : -1
  return s.taps[Math.min(i + 1, s.taps.length - 1)]!
}
const canUndo = (s: TodayStop) => !!s.undo && Date.parse(s.undo.until) > now.value

async function tap(s: TodayStop, kind: PartnerKind) {
  if (kind === 'on_my_way' && !eta[s.lineId]) {
    toast.add({ color: 'warning', title: 'How far are you?', description: 'Pick the minutes first: the guest sees them.' })
    return
  }
  busy.value = s.lineId
  try {
    await $fetch(`/api/partner/${props.slug}/lines/${s.lineId}/status`, { method: 'POST', body: { kind, ...(kind === 'on_my_way' ? { minutes: eta[s.lineId] } : {}) } })
    emit('changed')
  }
  catch (e) {
    toast.add({ color: 'error', title: 'That didn\'t go through', description: fetchProblem(e) })
  }
  finally {
    busy.value = null
  }
}

async function undo(s: TodayStop) {
  if (!s.undo) return
  busy.value = s.lineId
  try {
    await $fetch(`/api/partner/${props.slug}/lines/${s.lineId}/status`, { method: 'POST', body: { undo: s.undo.id } })
    emit('changed')
  }
  catch (e) {
    toast.add({ color: 'error', title: 'Couldn\'t undo', description: fetchProblem(e) })
  }
  finally {
    busy.value = null
  }
}

async function showContact(s: TodayStop) {
  busy.value = s.lineId
  try {
    contact[s.lineId] = await $fetch(`/api/partner/${props.slug}/lines/${s.lineId}/contact`)
  }
  catch (e) {
    toast.add({ color: 'error', title: 'Can\'t show the guest\'s number', description: fetchProblem(e) })
  }
  finally {
    busy.value = null
  }
}
</script>

<template>
  <section v-if="stops.length" class="flex flex-col gap-3" aria-labelledby="today-h">
    <div class="flex flex-col gap-1">
      <h2 id="today-h" class="text-2xl font-extrabold text-highlighted">
        Today, {{ stops.length === 1 ? '1 trip' : `${stops.length} trips` }}
      </h2>
      <p class="text-sm text-muted">
        Tap as you go. The guest sees each tap with its time.
      </p>
    </div>
    <UAlert v-if="!canAnswer" color="neutral" variant="subtle" icon="i-lucide-info" title="Only your organisation's owners and admins can tap" description="You can see today's stops and what's been tapped." />

    <article v-for="s in stops" :key="s.lineId" class="rounded-xl border border-default bg-elevated p-4 flex flex-col gap-3" :aria-label="`${s.label}, ${s.startTime || 'all day'}`">
      <p v-if="s.surprise" class="flex items-center gap-2 rounded-lg bg-error px-3 py-2 text-sm font-bold text-inverted">
        <UIcon name="i-lucide-gift" class="size-4 shrink-0" />
        {{ SURPRISE_PARTNER_NOTE }}
      </p>
      <div class="flex flex-col">
        <span class="text-sm font-bold text-muted">{{ shortDay(s.onDate) }}{{ s.startTime ? ` · ${s.startTime}` : '' }} · {{ unitsText(s.units, s.unitLabel) }}</span>
        <h3 class="text-xl font-extrabold text-highlighted leading-tight">{{ s.label }}</h3>
        <span v-if="s.arrival" class="text-sm font-semibold">{{ arrivalWords(s.arrival) }}</span>
        <span class="text-sm text-muted">Booking {{ s.code }}</span>
      </div>
      <p class="rounded-lg bg-muted px-3 py-2 text-sm font-bold" aria-live="polite">{{ said(s) }}</p>

      <template v-if="canAnswer">
        <div v-if="s.transfer && nextTap(s) === 'on_my_way'" class="flex flex-col gap-2">
          <p class="text-sm font-bold">How far are you?</p>
          <div class="grid grid-cols-5 gap-2" role="radiogroup" :aria-label="`Minutes away, ${s.label}`">
            <button
              v-for="m in ETA_CHOICES"
              :key="m"
              type="button"
              role="radio"
              :aria-checked="eta[s.lineId] === m"
              class="min-h-12 rounded-lg border text-base font-bold"
              :class="eta[s.lineId] === m ? 'border-primary bg-primary/10 text-primary' : 'border-accented'"
              @click="eta[s.lineId] = m"
            >
              {{ m }}
            </button>
          </div>
          <p class="text-xs text-muted">Minutes. Guests see what you pick.</p>
        </div>
        <UButton block size="xl" :label="nextTap(s) === 'on_my_way' && eta[s.lineId] ? `On my way, about ${eta[s.lineId]} min` : TAP_LABEL[nextTap(s)]" :loading="busy === s.lineId" :disabled="!!busy && busy !== s.lineId" @click="tap(s, nextTap(s))" />
        <div class="flex flex-wrap gap-2">
          <UButton v-for="k in s.taps.filter(k => k !== nextTap(s))" :key="k" color="neutral" variant="outline" size="lg" :label="TAP_LABEL[k]" :disabled="!!busy || (k === 'on_my_way' && !eta[s.lineId])" @click="tap(s, k)" />
        </div>
        <UButton v-if="canUndo(s)" color="neutral" variant="ghost" size="lg" icon="i-lucide-undo-2" :label="`Undo ${statusLabel(s.latest?.kind)?.toLowerCase() ?? 'last tap'}`" :disabled="!!busy" @click="undo(s)" />
      </template>

      <div v-if="s.transfer && canAnswer" class="rounded-lg border border-default px-3 py-2 text-sm flex flex-col gap-2">
        <template v-if="contact[s.lineId]">
          <span><b>{{ contact[s.lineId]!.firstName }}</b>, lead guest</span>
          <UButton v-if="contact[s.lineId]!.phone" :to="`tel:${contact[s.lineId]!.phone}`" color="neutral" variant="outline" size="lg" icon="i-lucide-phone" :label="`Call ${contact[s.lineId]!.firstName}`" />
          <span v-else class="text-muted">No phone on this booking; they gave an email.</span>
        </template>
        <template v-else-if="s.contactOpen">
          <UButton color="neutral" variant="outline" size="lg" icon="i-lucide-user" label="Show the guest's number" :disabled="!!busy" @click="showContact(s)" />
          <span class="text-muted">Shown from 2 hours before the pick-up to 2 hours after. Each view is kept.</span>
        </template>
        <span v-else class="text-muted">The lead guest's name and phone show from 2 hours before the pick-up to 2 hours after.</span>
      </div>
    </article>
    <p class="text-sm text-muted px-1">
      Taps never decide what you're paid. A missed tap just means the guest hears less.
    </p>
  </section>
</template>
