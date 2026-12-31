<script setup lang="ts">
/**
 * What I understood of the guest's words, as chips they can change (#1270,
 * D470, board E3): where, when, the feel, and where they start. Each changes
 * the words themselves, still in their box above, so there is one answer to
 * "what did I say". Where they are going and starting from are kept on the
 * phone (`useTrip()`), and never go in an address: `TellMeSheet` takes places
 * out of the words it carries on.
 */
import type { NearFrom } from '../../shared/utils/nearYou'
import type { PlannerRules } from '../../shared/utils/plannerDefaults'
import { PLANNER_DEFAULTS } from '../../shared/utils/plannerDefaults'
import type { Heard } from '../composables/useHeard'
import { placeSaid, sayFeel, sayWhen } from '../lib/placeSaid'
import { PLACES_OFF } from '../../shared/utils/places'
import type { ProvenPlace } from '../lib/ghanaTowns'
import PlaceField from './PlaceField.vue'

const props = defineProps<{ words: string, heard: Heard, rules: PlannerRules | null, proven: ProvenPlace[] }>()
/** `picked`: chosen by hand, so what the words say is no longer asked about it */
const emit = defineEmits<{ words: [text: string], picked: [which: 'to' | 'from'] }>()
const { to, from, setTo, setFrom } = useTrip()
const rules = computed(() => props.rules ?? PLANNER_DEFAULTS)
const open = ref<'to' | 'when' | 'feel' | 'from' | null>(null)
const toggle = (which: 'to' | 'when' | 'feel' | 'from') => { open.value = open.value === which ? null : which }

const root = ref<HTMLElement | null>(null)
/** What they tapped has gone: the keyboard and the screen reader go back to the chip it was under */
function close() {
  const was = open.value
  open.value = null
  nextTick(() => (root.value?.querySelector<HTMLElement>(`[data-chip="${was}"]`) ?? root.value?.querySelector<HTMLElement>('[data-chip]'))?.focus())
}
/** The place said is changed where it stands; one that was only kept has no words to change. A name the words alone would read as another place, or none, isn't put in them: the chip says it */
function put(which: 'to' | 'from', place: NearFrom | null) {
  const was = props.heard[`${which}Was`]
  const now = (by: string) => props.words.replace(was!, by).replace(/\s+/g, ' ').trim()
  if (was) {
    const named = place && now(`${which === 'to' ? 'near' : 'from'} ${place.name}`)
    const read = named ? placeSaid(named, { proven: props.proven })[which] : null
    emit('words', named && read?.lat === place!.lat && read.lng === place!.lng ? named : now(''))
  }
  emit('picked', which)
}
function going(place: NearFrom | null, keep: NearFrom | null = place) {
  setTo(place, keep)
  put('to', place)
  close()
}
function starting(place: NearFrom | null, keep: NearFrom | null = place) {
  setFrom(place, keep)
  put('from', place)
  close()
}
const WHENS = ['this weekend', 'next weekend', 'midweek'] as const
const title = (s: string) => s[0]!.toUpperCase() + s.slice(1)
function say(text: string) {
  emit('words', text)
  close()
}
</script>

<template>
  <div ref="root" class="mx-4 mt-3" data-heard>
    <div class="flex flex-wrap gap-2" role="group" aria-label="What I understood. Tap one to change it">
      <button type="button" class="h-chip" :class="{ 'is-ask': !to }" :aria-expanded="open === 'to'" data-chip="to" @click="toggle('to')"><i aria-hidden="true" />{{ to ? `Near ${to.name}` : 'Where?' }}</button>
      <button type="button" class="h-chip" :class="{ 'is-ask': !heard.when }" :aria-expanded="open === 'when'" data-chip="when" @click="toggle('when')"><i aria-hidden="true" />{{ heard.whenWords ?? 'When?' }}</button>
      <button v-if="heard.feel" type="button" class="h-chip" :aria-expanded="open === 'feel'" data-chip="feel" @click="toggle('feel')"><i aria-hidden="true" />{{ title(heard.feel) }}</button>
      <button type="button" class="h-chip" :class="{ 'is-ask': !from }" :aria-expanded="open === 'from'" data-chip="from" @click="toggle('from')"><i aria-hidden="true" />{{ from ? placeWords(from, rules.road.outKm) : 'Starting from?' }}</button>
    </div>
    <div v-if="open" class="mt-2 rounded-ds-l bg-ds-surface-muted p-3">
      <template v-if="open === 'to' || open === 'from'">
        <PlaceField :key="open" :input-id="`heard-${open}`" :label="open === 'to' ? 'Where are you going?' : 'Where are you starting from?'" :near="open === 'to' ? to : from" :road="rules.road" :places="open === 'to' ? PLACES_OFF : rules.places" autofocus @chose="(p, keep) => open === 'to' ? going(p, keep) : starting(p, keep)" />
        <button v-if="open === 'to' ? to : from" type="button" class="h-opt mt-2" @click="open === 'to' ? going(null) : starting(null)">{{ open === 'to' ? DEFAULT_TO.anywhere : 'Forget where I start' }}</button>
      </template>
      <div v-else-if="open === 'when'" class="flex flex-wrap gap-2">
        <button v-for="w in WHENS" :key="w" type="button" class="h-opt" :aria-pressed="heard.when === w" @click="say(sayWhen(words, w))">{{ title(w) }}</button>
      </div>
      <div v-else class="flex flex-wrap gap-2">
        <button v-for="f in (['quiet', 'lively'] as const)" :key="f" type="button" class="h-opt" :aria-pressed="heard.feel === f" @click="say(sayFeel(words, f))">{{ title(f) }}</button>
        <button type="button" class="h-opt" @click="say(sayFeel(words, null))">Either</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.h-chip, .h-opt { display: inline-flex; align-items: center; gap: 0.5rem; min-height: 44px; padding: 0 0.875rem; border: 1px solid var(--ds-line); border-radius: 999px; background: var(--ds-surface-raised); color: var(--ds-ink); font-size: 0.875rem; font-weight: 700; }
.h-chip i { width: 8px; height: 8px; border-radius: 50%; background: var(--ds-lagoon); }
.h-chip.is-ask { border: 1px dashed var(--ds-line-strong); }
.h-chip.is-ask i { border: 1.5px solid var(--ds-ink-muted); background: none; }
.h-chip[aria-expanded='true'] { border-color: var(--ds-ink); }
.h-opt { border-color: var(--ds-line-strong); }
.h-opt[aria-pressed='true'] { border-color: var(--ds-ink); box-shadow: inset 0 0 0 1px var(--ds-ink); background: var(--ds-surface-tint); }
button:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
