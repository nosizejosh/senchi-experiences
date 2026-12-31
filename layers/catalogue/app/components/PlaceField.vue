<script setup lang="ts">
/**
 * Type a place (#889, D382; #1270, D467, D470): one field for where a guest
 * starts (Near you), where they are going (the Stays door's Somewhere else)
 * and the chips in Tell me. Our own towns answer on the phone. For a start, and
 * only when a map company is chosen in System → Planner, what is typed is also
 * looked up through our own server, for landmarks, hotels and addresses
 * (`usePlaceSearch()`); the hint names only what can be found. A field for
 * where they are going passes `PLACES_OFF`: it is never sent (D470). Always loaded
 * with a sheet, never with a page: it brings the list of towns.
 */
import type { NearFrom } from '../../shared/utils/nearYou'
import { ghanaPostCode, PLACE_TERMS, type PlacesNow, type PlaceSuggestion } from '../../shared/utils/places'
import type { RoadRules } from '../../shared/utils/plannerDefaults'
import { fromTown, nearestTown, searchTowns } from '../lib/ghanaTowns'
import PlaceRow from './PlaceRow.vue'

const props = withDefaults(defineProps<{
  /** Where they are, or are going: the closest of two like names comes first */
  near: NearFrom | null
  road: RoadRules
  places: PlacesNow
  inputId?: string
  /** What it asks, for screen readers and as the hint in the box */
  label?: string
  autofocus?: boolean
  /** The sheet has a map to fall back on */
  map?: boolean
}>(), { inputId: 'n-type', label: undefined, autofocus: false, map: false })
/** The second: what the phone may remember, when that isn't the place itself */
const emit = defineEmits<{ chose: [place: NearFrom, keep: NearFrom | null] }>()

const typed = ref('')
const problem = ref<string | null>(null)
// Only Near you's own field, which has the map: the others are asked for a town, and know what to do with no other (#1306)
const proven = useProvenPlaces(props.map)
const found = computed(() => searchTowns(typed.value, 6, props.near, proven.value))
const code = computed(() => ghanaPostCode(typed.value))
const { more, looking, placing, place } = usePlaceSearch(typed, () => found.value.map(t => t.name), () => props.near, () => props.places)
const town = (t: Parameters<typeof fromTown>[0]) => { const p = fromTown(t); emit('chose', p, p) }
async function chooseFound(s: PlaceSuggestion) {
  problem.value = null
  const spot = await place(s)
  if (spot === 'busy') return
  if (!spot) {
    problem.value = 'I couldn\'t put that place on the road just now. Try again, or pick a town.'
    return
  }
  // Starting at Kotoka puts an airport pick-up on the plan, whoever's list it came from
  const airport = startPlace(AIRPORT_SLUG)!
  if (s.kind === 'airport' && straightKm(spot, airport) < 3) return town(airport)
  if (PLACE_TERMS[props.places.provider].onPhone) return emit('chose', spot, spot)
  const by = nearestTown(spot, props.road.nameWithinKm)?.town
  emit('chose', { ...spot, visit: true }, by ? fromTown(by) : null)
}
const orMap = computed(() => props.map ? ', or set it on the map' : '')
const first = () => found.value[0] ? town(found.value[0]) : more.value[0] && chooseFound(more.value[0])

const box = ref<HTMLInputElement | null>(null)
onMounted(() => { if (props.autofocus) box.value?.focus() })
</script>

<template>
  <div>
    <label class="sr-only" :for="inputId">{{ label ?? (places.on ? 'Another place' : 'Another town') }}</label>
    <input :id="inputId" ref="box" v-model="typed" type="search" class="n-type" :placeholder="places.on ? 'A town, landmark, hotel or address' : label ?? 'Another town'" autocomplete="off" enterkeyhint="search" :maxlength="places.on ? 80 : 40" @keydown.enter.prevent="first">
    <p v-if="places.on" class="mt-1 text-[0.8125rem] text-ds-ink-muted">What you type here is also looked up {{ places.name ? `with ${places.name}` : 'on my own map server' }}, and so is the road from a place you choose.</p>
    <p v-if="problem" class="mt-2 text-sm font-semibold text-ds-danger" role="alert">{{ problem }}</p>
    <div v-if="typed.trim()" class="mt-1" role="group" :aria-label="places.on ? 'Places found' : 'Towns found'">
      <PlaceRow v-for="t in found" :key="`${t.name} ${t.lat} ${t.lng}`" :name="t.name" :line="t.region" :kind="t.kind ?? 'town'" :typed="typed" data-found @click="town(t)" />
      <PlaceRow v-for="s in more" :key="s.id" :name="s.name" :line="s.area" :kind="s.kind" :typed="typed" data-place :disabled="placing" @click="chooseFound(s)" />
      <p v-if="more.length && places.credit" class="pt-1 text-right text-[0.8125rem] text-ds-ink-muted" translate="no">{{ places.credit }}</p>
      <p v-if="looking" class="py-3 text-sm" role="status">Looking…</p>
      <p v-else-if="!found.length && !more.length" class="py-3 text-sm" role="status">{{ code ? 'I can\'t read a GhanaPost GPS address yet. Type the area' : places.on ? 'I can\'t find that place. Try the town' : 'I don\'t know that town yet. Try a bigger one nearby' }}{{ orMap }}.</p>
    </div>
  </div>
</template>

<style scoped>
.n-type { width: 100%; height: 48px; padding: 0 1.125rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-size: 1rem; color: var(--ds-ink); }
.n-type::placeholder { color: var(--ds-ink-muted); opacity: 1; }
.n-type:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
