<script setup lang="ts">
/**
 * Where are you starting from? (#131, D182; #889, D382, canvas "Near you says
 * where you are", B). Opens on the place it has: a road from there to what's
 * on, with the time to each, so a wrong guess shows. One tap on a town nearby
 * puts it right; typing finds any other, and the map takes a tap or a pin.
 *
 * Near me asks the phone for its place only when tapped, keeps it to about a
 * kilometre and names it from our own list, all on this phone. **What is typed**
 * is found in our own list here too. Nothing is sent anywhere, unless a map
 * company is chosen in System → Planner (#1270, D467): then what is typed is
 * also looked up, for landmarks, hotels and addresses, and Home asks for the
 * road from that kilometre (D468), both through our own server. The sheet says
 * so before the tap, and marks the place with the company it named (`told`).
 * Planning from abroad shows prices in pounds, dollars or euros
 * beside the cedis. Loaded only when opened. Guest page: no Nuxt UI.
 */
import type { Foreign } from '../../shared/utils/fx'
import type { NearFrom } from '../../shared/utils/nearYou'
import type { PlacesNow } from '../../shared/utils/places'
import type { RoadRules } from '../../shared/utils/plannerDefaults'
import { fromTown, nameSpot, townsAround } from '../lib/ghanaTowns'
import PlaceField from './PlaceField.vue'
import { MAP_TILES } from '../lib/nearMap'
import { roadPath, roadStops, roadX } from '../lib/nearRoad'

const props = defineProps<{ from: NearFrom | null, to?: NearFrom | null, items: Array<{ name: string, kind?: string | null, place?: { lat: number, lng: number } | null, minutes?: number | null }>, road: RoadRules, places: PlacesNow }>()
/** The second: what the phone may remember, when that isn't the place itself */
const emit = defineEmits<{ chose: [from: NearFrom | null, keep?: NearFrom | null], /** A stop on the road: where they are going (#1270, D470) */ to: [to: NearFrom], forget: [], close: [] }>()
const sheet = ref<{ close: () => void } | null>(null)
const problem = ref<string | null>(null)
const finding = ref(false)
/** What the browser says before any tap: 'denied' shows the blocked line at once, 'granted' changes the hint (#987) */
const allowed = ref<'granted' | 'denied' | 'prompt' | null>(null)
onMounted(async () => {
  try {
    const status = await navigator.permissions?.query({ name: 'geolocation' })
    if (!status) return
    allowed.value = status.state
    status.onchange = () => { allowed.value = status.state }
  }
  catch { /* a browser without the query asks on the tap, as before */ }
})
/** Who hears the area, said before a tap that sends it (D468); null with our own list */
const roadWith = computed(() => !props.places.on ? null : props.places.name ? `look up the road from it with ${props.places.name}` : 'work out the road from it on my own map server')
const hint = computed(() => allowed.value === 'denied'
  ? 'Location is blocked for this site: allow it in your browser\'s site settings, or pick a place.'
  : `${allowed.value === 'granted' ? 'Your phone has already allowed it.' : 'Your phone asks first.'} ${roadWith.value ? `I keep only the area, to about a kilometre, and ${roadWith.value}.` : 'I keep only the area, on this phone.'}`)
/** A place from the phone or the map, with the company this sheet named beside the button */
const toldOf = (f: NearFrom): NearFrom => props.places.company ? { ...f, told: props.places.company } : f
/** Each way a phone fails has its own line, so the guest knows which setting to look at (#987) */
const BLOCKED = 'Location is blocked for this site. Allow it in your browser\'s site settings (in the installed app: its permissions), then tap Near me again. Or pick a place.'
const whyNot = (code?: number): string =>
  code === 1 ? BLOCKED
    : code === 3 ? 'That took too long. Try again, or pick a place.'
      : 'Your phone couldn\'t find where you are. Check that location is on, or pick a place.'
const currency = useState<Foreign | null>('fx-currency', () => null)

/** Chosen in words or by a tap on a name: the guest has told me, so the sheet goes */
function choose(f: NearFrom | null, keep: NearFrom | null = f) {
  emit('chose', f, keep)
  sheet.value?.close()
}
const heading = computed(() => !props.from ? 'Where are you starting from?' : props.from.name === UNNAMED ? 'Your road from here' : `Your road from ${props.from.name}`)
const under = computed(() => {
  const f = props.from
  if (!f) return 'I sort things by how long they take to get to by road.'
  if (!f.found) return stops.value.some(s => s.town) ? 'Tap a stop and I\'ll go there with you.' : 'The closest things are first.'
  if (f.km == null) return 'I have no name for your area, but I can still work out the times.'
  return f.km < 1 ? `I think you're in ${f.name}.` : `I think you're about ${f.km} km from ${f.name}.`
})
const stops = computed(() => props.from ? roadStops(props.items, props.from, props.road) : [])
function goTo(s: { town: { name: string, lat: number, lng: number } | null }) {
  if (!s.town) return
  emit('to', fromTown(s.town))
  sheet.value?.close()
}
function forget() {
  emit('forget')
  sheet.value?.close()
}

/* A place kept before places had names gets one now (#889) */
onMounted(() => {
  if (props.from?.found && props.from.name === UNNAMED) emit('chose', { ...nameSpot(props.from, props.road.nameWithinKm), ...(props.from.told ? { told: props.from.told } : {}) })
})

const NEARBY = 4
const airport = startPlace(AIRPORT_SLUG)!
const toPlace = (p: { slug: string, name: string, lat: number, lng: number }): NearFrom => ({ slug: p.slug, name: p.name, lat: p.lat, lng: p.lng })
/* Someone in Accra may have just landed: Kotoka is never a guess (it puts a pick-up on the plan), so it is offered */
const nearby = computed(() => props.from ? [...townsAround(props.from, NEARBY).map(fromTown), ...(props.from.slug !== AIRPORT_SLUG && inAccra(props.from, props.road.accraKm) ? [toPlace(airport)] : [])] : START_PLACES.map(toPlace))
const head = ref<HTMLElement | null>(null)
const abroadOpen = ref(false)
/* A guess from the phone stays open, so the guest sees where I put them; asking again asks the phone afresh */
function nearMe() {
  problem.value = null
  if (!('geolocation' in navigator)) {
    problem.value = 'This browser can\'t say where you are. Pick a place instead.'
    return
  }
  if (allowed.value === 'denied') {
    problem.value = BLOCKED
    return
  }
  finding.value = true
  const none = (err?: { code?: number }) => {
    finding.value = false
    problem.value = whyNot(err?.code)
  }
  navigator.geolocation.getCurrentPosition((pos) => {
    const spot = roundSpot(pos.coords.latitude, pos.coords.longitude)
    if (!spot) return none({ code: 2 })
    finding.value = false
    if (!roadReaches(spot)) {
      problem.value = 'You look too far away to come by road. Under Planning from abroad, choose your money and I\'ll start you at Kotoka airport.'
      abroadOpen.value = true
      return
    }
    emit('chose', toldOf(nameSpot(spot, props.road.nameWithinKm)))
    // The button that was tapped may have gone with the answer
    nextTick(() => head.value?.focus())
  }, none, { enableHighAccuracy: false, timeout: 10_000, maximumAge: props.from ? 0 : 600_000 })
}

/* The map, in the same sheet */
const mapping = ref(false)
const pinned = ref<NearFrom | null>(null)
const mapHead = ref<HTMLElement | null>(null)
const mapButton = ref<HTMLElement | null>(null)
/** A map company's place isn't put on our own map (`visit`): its terms */
const onMap = computed(() => props.from?.visit ? null : props.from)
async function openMap() {
  pinned.value = onMap.value
  mapping.value = true
  await nextTick()
  mapHead.value?.focus()
}
async function leaveMap() {
  mapping.value = false
  await nextTick()
  mapButton.value?.focus()
}

function keepMoney(c: string) {
  try {
    localStorage.setItem(FX_CHOICE_KEY, c)
  }
  catch { /* storage off: for this visit only */ }
}
function abroad(c: Foreign) {
  currency.value = c
  keepMoney(c)
  choose(toPlace(airport))
}
/** Back to cedis alone, whatever the browser's region says; the starting place stays */
function cedisOnly() {
  currency.value = null
  keepMoney(FX_CEDIS_ONLY)
  sheet.value?.close()
}
</script>

<template>
  <SlideSheet ref="sheet" labelledby="n-h" class="near-sheet" @close="emit('close')">
    <template #top>
      <h2 v-if="mapping" id="n-h" ref="mapHead" tabindex="-1" class="font-heading text-xl font-extrabold outline-none">Set it on the map</h2>
      <h2 v-else id="n-h" ref="head" tabindex="-1" class="font-heading text-xl font-extrabold outline-none">{{ heading }}</h2>
    </template>

    <template v-if="mapping">
      <p class="px-5 pb-3 text-sm text-ds-ink-muted">Tap where you are, or drag the pin.</p>
      <LazyNearYouMap v-model="pinned" :start="onMap" :within="road.nameWithinKm" />
      <p class="px-5 py-4 font-heading text-lg font-extrabold" role="status">{{ pinned ? placeWords(pinned, road.outKm) : 'No pin yet' }}</p>
      <p v-if="!MAP_TILES" class="px-5 pb-4 text-[0.8125rem] text-ds-ink-muted">The map is my own drawing, and roughly right. Shapes: <a class="underline" href="https://www.naturalearthdata.com" rel="noopener">Natural Earth</a>. Towns: <a class="underline" href="https://www.geonames.org" rel="noopener">GeoNames</a>.</p>
    </template>

    <div v-else class="px-5 pb-5">
      <p class="text-sm text-ds-ink-muted" role="status">{{ under }}</p>
      <div v-if="from && stops.length" class="n-road" :style="{ height: `${stops.length * 78 + 66}px` }">
        <svg class="n-line" :viewBox="`0 0 150 ${stops.length * 78 + 66}`" width="150" :height="stops.length * 78 + 66" aria-hidden="true">
          <path v-for="k in 2" :key="k" :d="roadPath(stops.length)" :class="k === 1 ? 'is-road' : 'is-dash'" />
        </svg>
        <ol aria-label="What's up the road, the furthest first">
          <li v-for="(s, i) in stops" :key="s.name" class="n-stop" :style="{ top: `${i * 78}px`, paddingLeft: `${roadX(i, stops.length) + 18}px` }">
            <span class="n-dot" :class="{ 'is-to': to && s.town?.name === to.name }" :style="{ left: `${roadX(i, stops.length) - 11}px` }" aria-hidden="true" />
            <component :is="s.town ? 'button' : 'div'" :type="s.town ? 'button' : undefined" class="n-go" :class="{ 'is-to': to && s.town?.name === to.name }" :aria-current="to && s.town?.name === to.name ? 'true' : undefined" :data-stop="s.town?.name" @click="goTo(s)">
              <span class="min-w-0 flex-1">
                <span class="block font-bold">{{ s.name }}</span>
                <span class="block text-sm">{{ travelWords(s.minutes) }}<template v-if="s.minutes >= 5"> by road</template></span>
                <span class="block truncate text-sm text-ds-ink-muted">{{ s.what }}</span>
              </span>
              <svg v-if="s.town" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
            </component>
          </li>
          <li class="n-stop" :style="{ top: `${stops.length * 78}px`, paddingLeft: `${roadX(stops.length, stops.length) + 32}px` }">
            <span class="n-dot is-you" :style="{ left: `${roadX(stops.length, stops.length) - 15}px` }" aria-hidden="true" />
            <span class="block font-bold">{{ from.name === UNNAMED ? 'You are here' : `You, ${startWords(from)}` }}</span>
            <span v-if="from.found" class="block text-sm text-ds-ink-muted">To about a kilometre</span>
          </li>
        </ol>
      </div>

      <div v-else-if="!from" class="n-home mt-4">
        <p class="text-sm font-bold">Coming home for Homecoming? I'll start you at Kotoka</p>
        <p class="text-[0.8125rem] text-ds-ink-muted">and plan from the moment you land.</p>
        <button type="button" class="n-chip mt-2" @click="choose(toPlace(airport))">Start at Kotoka airport</button>
      </div>

      <button v-if="!from" type="button" class="n-wide mt-4" :disabled="finding" @click="nearMe">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l18-8-8 18-2-8z" /></svg>
        {{ finding ? 'Asking your phone…' : 'Near me' }}
      </button>
      <p v-if="!from" class="n-hint mt-1 text-center text-[0.8125rem] text-ds-ink-muted">{{ hint }}</p>
      <p v-if="problem" class="mt-2 text-sm font-semibold text-ds-danger" role="alert">{{ problem }}</p>

      <h3 id="n-near" class="mt-4 font-bold">{{ from ? 'Not where you are? Tap your town' : 'Or a place' }}</h3>
      <div class="mt-2 flex flex-wrap gap-2" role="group" aria-labelledby="n-near">
        <button v-for="p in nearby" :key="p.name" type="button" class="n-chip" data-town @click="choose(p)">{{ p.name }}</button>
      </div>
      <PlaceField class="mt-3" :near="from" :road="road" :places="places" map @chose="choose" />
      <div class="mt-3 flex flex-wrap gap-2">
        <button ref="mapButton" type="button" class="n-chip" @click="openMap">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14" /></svg>
          Set it on the map
        </button>
        <button v-if="from" type="button" class="n-chip" :disabled="finding" @click="nearMe">{{ finding ? 'Asking your phone…' : 'Near me' }}</button>
      </div>
      <p v-if="from && roadWith" class="n-hint mt-2 text-[0.8125rem] text-ds-ink-muted">Near me and the map: I keep only the area, to about a kilometre, and {{ roadWith }}.</p>

      <details class="n-abroad mt-4" :open="abroadOpen">
        <summary>Planning from abroad?</summary>
        <p class="text-[0.8125rem] text-ds-ink-muted">I'll show prices in your money beside the cedis, and times from the airport. You pay in cedis.</p>
        <div class="mt-2 flex flex-wrap gap-2">
          <button type="button" class="n-chip" :aria-pressed="currency === 'GBP'" @click="abroad('GBP')">Pounds (£)</button>
          <button type="button" class="n-chip" :aria-pressed="currency === 'USD'" @click="abroad('USD')">Dollars ($)</button>
          <button type="button" class="n-chip" :aria-pressed="currency === 'EUR'" @click="abroad('EUR')">Euros (€)</button>
          <button type="button" class="n-chip" :aria-pressed="currency === null" @click="cedisOnly">Cedis only</button>
        </div>
      </details>
      <button v-if="from || to" type="button" class="n-forget" @click="forget">Forget my place</button>
    </div>

    <template v-if="mapping" #foot>
      <p v-if="roadWith" class="n-hint mb-2 text-center text-[0.8125rem] text-ds-ink-muted">I keep only the area, to about a kilometre, and {{ roadWith }}.</p>
      <button type="button" class="n-use" :disabled="!pinned" @click="pinned && choose(pinned.found ? toldOf(pinned) : pinned)">Use this place</button>
      <button type="button" class="n-forget" @click="leaveMap">Back</button>
    </template>
  </SlideSheet>
</template>

<style scoped>
.n-wide { display: flex; width: 100%; align-items: center; justify-content: center; gap: 0.5rem; min-height: 48px; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-weight: 800; }
.n-chip { display: inline-flex; align-items: center; gap: 0.375rem; min-height: 44px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-size: 0.875rem; font-weight: 700; color: var(--ds-ink); }
.n-chip[aria-pressed='true'] { border-color: var(--ds-ink); background: var(--ds-surface-tint); }
.n-home { padding: 0.75rem 1rem; border-radius: 16px; background: var(--ds-surface-tint); }
.n-abroad summary { display: flex; align-items: center; min-height: 44px; font-size: 0.9375rem; font-weight: 700; cursor: pointer; }
.n-forget { display: block; min-height: 44px; width: 100%; font-size: 0.875rem; font-weight: 600; color: var(--ds-ink-muted); text-decoration: underline; }
.n-use { width: 100%; min-height: 52px; border-radius: 999px; background: var(--ds-primary); color: var(--ds-on-primary); font-weight: 800; }
.n-use:disabled { background: var(--ds-surface-muted); color: var(--ds-ink-muted); }
/* The road, from you at the foot to the furthest thing at the top */
.n-road { position: relative; margin-top: 1rem; }
.n-line { position: absolute; left: 0; top: 0; }
.n-line path { fill: none; stroke-linecap: round; }
.n-line .is-road { stroke: #e3e3e3; stroke-width: 24; }
.n-line .is-dash { stroke: var(--ds-line-strong); stroke-width: 2; stroke-dasharray: 7 9; }
.n-stop { position: absolute; left: 0; right: 0; line-height: 1.3; }
.n-dot { position: absolute; top: 3px; width: 22px; height: 22px; border: 4px solid #fff; border-radius: 50%; background: var(--ds-lagoon-deep); box-shadow: 0 0 0 2px var(--ds-lagoon-deep); }
/* A stop is a place to go: 72 px of the 78 between stops, so the thumb has room */
.n-go { display: flex; width: 100%; align-items: center; gap: 0.5rem; min-height: 72px; margin-top: -4px; padding: 4px 6px 4px 8px; border-radius: var(--ds-radius-m); text-align: left; color: var(--ds-ink); }
button.n-go:hover, .n-go.is-to { background: var(--ds-surface-tint); }
.n-dot.is-to { background: var(--ds-primary); box-shadow: 0 0 0 2px var(--ds-primary); }
.n-dot.is-you { top: 0; width: 30px; height: 30px; background: var(--ds-primary); box-shadow: 0 0 0 2px var(--ds-primary); }
button:focus-visible, input:focus-visible, summary:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
