<script setup lang="ts">
/**
 * The trip on the day (#132, D204 to D207; canvas "Trip companion (#132)",
 * chosen 17 Dec: B's Now card, A's sky as See the whole day). On the trip
 * hub from the first stop's day to the day after the last: what is
 * happening now, how long, who to call; then the next stops; check-in at a
 * meeting place; share with family. Every status is a partner's tap or the
 * guest's own, with its time; nothing is tracked. Asks again every 30
 * seconds while the page is open and showing. Guest page: no Nuxt UI.
 */
import { currentStop, dayOver, farWords, latest, nowWords, statusLabel, thenList, UNDO_MS, type LiveStop, type LiveTimings, type TripEvent } from '../../shared/utils/liveDay'
import { AFTER } from '../../shared/utils/guestBooking'
import type { ArrivalWatch } from '../utils/arrivalWatch'
import type { GateView } from '../../../gates/shared/utils/gate'
import type { GuestCar } from '../../../tripdays/shared/utils/rideCar'
import { LIVE_DAY_RULES } from '../../shared/utils/liveDayRules'

interface Stop extends LiveStop { /** The gate, and where Directions goes (#1307) */ at?: MapPin | null, gate?: { view: GateView, path: string | null } | null, lat: number | null, lng: number | null, phone: string | null, driver?: { name: string, phone: string, car: string } | null, /** Chosen from the owner's list (#1123): the plate and the number come only in the two hours before */ cars?: GuestCar[] }
interface Share { on: boolean, path: string | null, endsAt: string | null, opened: number }
type Live = { live: false } | { live: true, now: string, stops: Stop[], events: TripEvent[], share: Share, canShare: boolean, timings?: LiveTimings }

const props = defineProps<{ code: string, token: string, occasion: string, ask: string | null, /** A quiet occasion, a funeral (#903) */ quiet?: boolean }>()

// The booking page fetched this already (same key), so it decides Next up or Now before its first render
const { data, refresh } = await useFetch<Live>(`/api/bookings/${props.code}/live`, { query: { token: props.token }, key: `live-${props.code}` })
const on = computed(() => data.value?.live === true ? data.value : null)

/* The clock starts at the server's time, so the first words match on both sides */
const now = ref(on.value ? Date.parse(on.value.now) : 0)
const checkedAt = ref<string | null>(null)
let tick: ReturnType<typeof setInterval> | undefined
let poll: ReturnType<typeof setInterval> | undefined
async function catchUp() {
  if (document.visibilityState !== 'visible') return
  await refresh()
  checkedAt.value = new Date().toISOString().slice(11, 16)
}
onMounted(() => {
  now.value = Date.now()
  checkedAt.value = new Date().toISOString().slice(11, 16)
  tick = setInterval(() => { now.value = Date.now() }, 15_000)
  poll = setInterval(catchUp, 30_000)
  document.addEventListener('visibilitychange', catchUp)
})
onBeforeUnmount(() => {
  clearInterval(tick)
  clearInterval(poll)
  document.removeEventListener('visibilitychange', catchUp)
  watcher?.stop()
})

const stops = computed(() => on.value?.stops ?? [])
const events = computed(() => on.value?.events ?? [])
const at = computed(() => new Date(now.value))
/* System → Reminders' late, near and end (#660); a page served before the setting has none, so the defaults */
const timings = computed(() => on.value?.timings)
const near = computed(() => timings.value?.nearMetres ?? LIVE_DAY_RULES.defaults.nearMetres)
const cur = computed(() => currentStop(stops.value, events.value, at.value) as Stop | null)
const over = computed(() => dayOver(stops.value, events.value, at.value, timings.value))
const words = computed(() => {
  if (!cur.value) return null
  if (over.value) return { title: AFTER[props.quiet ? 'quiet' : 'lively'].title, line: AFTER[props.quiet ? 'quiet' : 'lively'].live, step: null, late: false, updated: null }
  return nowWords(cur.value, events.value, at.value, timings.value)
})
const then = computed(() => thenList(stops.value, cur.value, at.value).slice(0, 4))
/* The gate, until they are there (#1307, design D) */
const directions = useDirections()
const gateOpen = ref(false)
const STEPS = ['Booked', 'On the way', 'Here', 'Picked up']

/* Check-in at the current stop (D206) */
const last = computed(() => cur.value ? latest(events.value, cur.value.lineId) : null)
const arrived = computed(() => !!last.value && ['checked_in', 'guests_arrived', 'boarding', 'back'].includes(last.value.kind))
const canCheckIn = computed(() => !!cur.value && !cur.value.transfer && !arrived.value && !over.value)
const myUndo = computed(() => last.value?.source === 'guest' && last.value.kind === 'checked_in' && now.value - Date.parse(last.value.at) <= UNDO_MS ? last.value.id : null)
const busy = ref(false)
const problem = ref<string | null>(null)
const errorOf = (e: unknown) => (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'That didn\'t go through. Check your signal and try again.'

async function checkIn(how: 'tap' | 'noticed', undo?: string, line = cur.value?.lineId) {
  if (!line) return
  busy.value = true
  problem.value = null
  try {
    await $fetch(`/api/bookings/${props.code}/checkin`, { method: 'POST', body: { token: props.token, line, ...(undo ? { undo } : { how }) } })
    confirmFar.value = false
    await refresh()
  }
  catch (e) {
    problem.value = errorOf(e)
  }
  finally {
    busy.value = false
  }
}

/* Tell me when I arrive: off until turned on; the location code loads only then, and the position stays on the phone */
const watching = ref(false)
const explaining = ref(false)
const distance = ref<number | null>(null)
const refused = ref(false)
const confirmFar = ref(false)
let watcher: ArrivalWatch | null = null
function toggleWatch() {
  if (watching.value) {
    watcher?.stop()
    watcher = null
    watching.value = false
    distance.value = null
    return
  }
  explaining.value = true
}
async function allowWatch() {
  explaining.value = false
  const place = cur.value
  if (!place?.lat || !place.lng) return
  // The stop being watched, kept: the Now card may move on while the phone is on its way
  const line = place.lineId
  const { watchArrival } = await import('../utils/arrivalWatch')
  watching.value = true
  refused.value = false
  watcher = watchArrival({ lat: place.lat, lng: place.lng }, {
    distance: (m) => { distance.value = m },
    near: () => { watching.value = false; checkIn('noticed', undefined, line) },
    refused: () => { watching.value = false; refused.value = true }
  }, near.value)
}
/* The Now card moved to another stop: stop watching for the old one */
watch(() => cur.value?.lineId, () => {
  if (!watcher) return
  watcher.stop()
  watcher = null
  watching.value = false
  distance.value = null
})
function imHere() {
  if (distance.value != null && distance.value > near.value) confirmFar.value = true
  else checkIn('tap')
}

/* Share my trip (D207) */
const share = computed(() => on.value?.share ?? null)
const sharing = ref(false)
const copied = ref(false)
// The same on the server and the phone, so the WhatsApp link is whole from the first render
const site = useRequestURL().origin
const shareUrl = computed(() => share.value?.path ? `${site}${share.value.path}` : '')
const shareMessage = computed(() => `Follow my ${props.occasion} today, as it happens: ${shareUrl.value}`)
async function setShare(v: boolean) {
  sharing.value = true
  problem.value = null
  try {
    await $fetch(`/api/bookings/${props.code}/share`, { method: 'POST', body: { token: props.token, on: v } })
    await refresh()
  }
  catch (e) {
    problem.value = errorOf(e)
  }
  finally {
    sharing.value = false
  }
}
async function copy() {
  try {
    await navigator.clipboard.writeText(shareUrl.value)
    copied.value = true
    setTimeout(() => { copied.value = false }, 2500)
  }
  catch { problem.value = 'Copying isn\'t allowed here. Press and hold the link to copy it.' }
}
const endsWords = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'Africa/Accra' })

/* See the whole day: the sky, with a Now line (A) */
const sky = ref(false)
const nowClock = computed(() => new Date(now.value).toISOString().slice(11, 16))
const today = computed(() => new Date(now.value).toISOString().slice(0, 10))
const skyRows = computed(() => stops.value.filter(s => s.date === today.value).map((s) => {
  const l = latest(events.value, s.lineId)
  return { ...s, status: statusLabel(l?.kind, l?.minutes), now: s.lineId === cur.value?.lineId }
}))
const nowBefore = computed(() => skyRows.value.findIndex(s => s.time > nowClock.value))
</script>

<template>
  <div v-if="on && cur && words" class="live mt-3">
    <!-- Now (B) -->
    <section class="now" aria-labelledby="now-h">
      <p class="now-label">Right now · {{ occasion }}</p>
      <h2 id="now-h" class="mt-2 font-heading text-[1.75rem] font-extrabold leading-tight" aria-live="polite">{{ words.title }}</h2>
      <p class="mt-1.5 text-base">{{ words.line }}</p>

      <ol v-if="cur.transfer && words.step != null" class="steps mt-4" :aria-label="`Pick-up: ${STEPS[words.step]}`">
        <li v-for="(label, i) in STEPS" :key="label" :class="{ 'is-done': i <= words.step }"><span class="dot" aria-hidden="true" /><span class="step-l">{{ label }}</span></li>
      </ol>

      <!-- Look for this car (#1123, canvas 10): the plate in the two hours before, the car itself from when it is chosen -->
      <div v-for="(c, i) in over ? [] : cur.cars ?? []" :key="i" class="look mt-4">
        <RideDrawing :kind="c.kind" :colour="c.colour" />
        <div class="p-4 text-center">
          <template v-if="c.plate"><p class="text-[0.8125rem]">Look for</p><p class="mt-1.5"><span class="plate">{{ c.plate }}</span></p></template>
          <p class="mt-2 font-extrabold">{{ c.words }}</p>
          <p v-if="c.driver" class="text-sm">{{ c.driver }} is driving</p>
          <a v-if="c.phone" :href="`tel:${c.phone}`" class="btn-main mt-3 w-full">Call {{ c.driver ?? cur.who }}</a>
        </div>
      </div>
      <p v-if="!over && cur.cars?.some(c => c.plate)" class="mt-3 text-sm">If the plate doesn't match, don't get in. Call the driver or ask me.</p>

      <!-- Their own driver once entered, else the partner's number (#1289) -->
      <p v-if="cur.transfer && cur.driver && !cur.cars?.length && !over" class="mt-3 text-base">Driving you: <b>{{ cur.driver.name }}</b>, {{ cur.driver.phone }}, in {{ cur.driver.car }}.</p>

      <div class="mt-4 flex flex-wrap gap-2">
        <a v-if="cur.transfer && !cur.cars?.some(c => c.phone) && (cur.driver || cur.phone)" :href="`tel:${cur.driver?.phone ?? cur.phone}`" class="btn-on">Call {{ cur.driver?.name ?? cur.who }}</a>
        <a v-if="words.late && ask" :href="ask" target="_blank" rel="noopener" class="btn-on">Ask a person on WhatsApp<span class="sr-only"> (opens WhatsApp)</span></a>
      </div>

      <GateCard v-if="canCheckIn && cur.gate" :gate="cur.gate.view" class="mt-4">
        <button type="button" @click="gateOpen = true">Show the gate</button>
        <a :href="directions(cur.place ?? cur.who, cur.gate.view.pin, `${cur.who}: the gate`)">Directions<span class="sr-only"> (opens maps)</span></a>
      </GateCard>
      <div v-else-if="canCheckIn && cur.place" class="mt-4 flex"><a :href="directions(cur.place, cur.at)" target="_blank" rel="noopener" class="btn-on">Directions<span class="sr-only"> (opens maps)</span></a></div>
      <LazyGateSheet v-if="gateOpen && cur.gate" :gate="cur.gate.view" :link="cur.gate.path" @close="gateOpen = false" />

      <!-- Check-in (D206): a tap, or the phone noticing within 300 m (System → Reminders); asked only when turned on -->
      <div v-if="canCheckIn" class="checkin mt-4">
        <button type="button" class="btn-main" :disabled="busy" @click="imHere">I'm here</button>
        <div v-if="confirmFar" class="far mt-3" role="alertdialog" aria-labelledby="far-h">
          <p id="far-h" class="font-extrabold">You look {{ farWords(distance ?? 0) }} from {{ cur.place || cur.label }}</p>
          <p class="mt-1 text-sm">If that's wrong, check in anyway.</p>
          <div class="mt-3 flex gap-2">
            <button type="button" class="btn-on" :disabled="busy" @click="checkIn('tap')">Check in anyway</button>
            <button type="button" class="btn-on" @click="confirmFar = false">Not yet</button>
          </div>
        </div>
        <div v-if="cur.lat != null && cur.lng != null" class="mt-3 flex items-center gap-3">
          <span class="flex-1 text-sm"><b id="arrive-h">Tell me when I arrive</b><br>
            <span v-if="watching">On while this page is open<template v-if="distance != null">. You're {{ farWords(distance) }} away.</template></span>
            <span v-else-if="refused">Location is off, so I can't notice. I'm here works the same.</span>
            <span v-else>Off. Uses your location while this page is open.</span>
          </span>
          <button type="button" role="switch" :aria-checked="watching" aria-labelledby="arrive-h" class="switch" :class="{ 'is-on': watching }" @click="toggleWatch"><i aria-hidden="true" /></button>
        </div>
        <div v-if="explaining" class="sheet mt-3" role="dialog" aria-labelledby="ask-h">
          <p id="ask-h" class="text-lg font-extrabold">Let me notice when you arrive?</p>
          <ul class="mt-2 space-y-1.5 text-sm">
            <li>Only while this page is open.</li>
            <li>I compare it with the meeting place on your phone. Your location is never sent or kept.</li>
            <li>You can still tap I'm here whenever you like.</li>
          </ul>
          <div class="mt-3 flex gap-2">
            <button type="button" class="btn-main" @click="allowWatch">Allow</button>
            <button type="button" class="btn-quiet" @click="explaining = false">Not now</button>
          </div>
        </div>
      </div>
      <button v-if="myUndo" type="button" class="mt-3 text-sm font-bold underline" :disabled="busy" @click="checkIn('tap', myUndo!)">Undo, I'm not there yet</button>

      <p class="mt-4 text-[0.8125rem]">
        <template v-if="words.updated && last?.source === 'guest'">From your check-in at {{ words.updated }}. </template>
        <template v-else-if="words.updated">From {{ cur.who }}'s tap at {{ words.updated }}, not a map. </template>Checked {{ checkedAt ?? nowClock }}.
      </p>
      <p v-if="problem" class="mt-2 text-sm font-bold" role="alert">{{ problem }}</p>
    </section>

    <!-- Then -->
    <section v-if="then.length" class="mt-4" aria-labelledby="then-h">
      <h2 id="then-h" class="then-h">Then</h2>
      <ul class="card mt-2">
        <li v-for="t in then" :key="t.lineId" class="then-row"><b class="w-12 flex-none">{{ t.time }}</b><span class="flex-1">{{ t.label }}</span><span class="text-[0.8125rem]">{{ t.when }}</span></li>
      </ul>
    </section>

    <!-- See the whole day: the sky with a Now line (A) -->
    <button type="button" class="btn-quiet mt-3 w-full" :aria-expanded="sky" aria-controls="sky" @click="sky = !sky">{{ sky ? 'Hide the whole day' : 'See the whole day' }}</button>
    <section v-if="sky" id="sky" class="sky mt-3" aria-label="The whole day">
      <div class="sky-bar" aria-hidden="true" />
      <ol>
        <template v-for="(s, i) in skyRows" :key="s.lineId">
          <li v-if="i === nowBefore" class="sky-now"><span>Now<br>{{ nowClock }}</span></li>
          <li class="sky-row">
            <span class="sky-time">{{ s.time || 'All day' }}</span>
            <span class="sky-stop" :class="{ 'is-now': s.now }">
              <b>{{ s.label }}</b>
              <span class="block text-[0.8125rem]">{{ s.who }}<template v-if="s.place"> · {{ s.place }}</template></span>
              <span class="pill mt-1">{{ s.status ?? 'Not yet' }}</span>
            </span>
          </li>
        </template>
        <li v-if="nowBefore === -1" class="sky-now"><span>Now<br>{{ nowClock }}</span></li>
      </ol>
    </section>

    <!-- Share my trip (D207) -->
    <section v-if="on.canShare" class="card mt-4" aria-labelledby="share-h">
      <div class="flex items-center gap-3">
        <h2 id="share-h" class="flex-1 text-base font-extrabold">Let family follow along</h2>
        <button type="button" role="switch" :aria-checked="!!share?.on" aria-labelledby="share-h" class="switch" :class="{ 'is-on': share?.on }" :disabled="sharing" @click="setShare(!share?.on)"><i aria-hidden="true" /></button>
      </div>
      <p class="mt-1 text-sm">They see where your day is and the times, and your first name. Never anyone else's name, phone numbers, prices or a map.</p>
      <template v-if="share?.on && shareUrl">
        <p class="link mt-3"><b class="link-url">{{ shareUrl }}</b><br><span class="text-[0.8125rem]">Stops working {{ share.endsAt ? endsWords(share.endsAt) : 'after the trip' }}. Opened {{ share.opened === 1 ? 'once' : `${share.opened} times` }}.</span></p>
        <a :href="`https://wa.me/?text=${encodeURIComponent(shareMessage)}`" target="_blank" rel="noopener" class="btn-main mt-3 w-full">Send on WhatsApp<span class="sr-only"> (opens WhatsApp)</span></a>
        <div class="mt-2 flex gap-2">
          <button type="button" class="btn-quiet flex-1" @click="copy">{{ copied ? 'Copied' : 'Copy link' }}</button>
          <button type="button" class="btn-quiet flex-1" :disabled="sharing" @click="setShare(false)">Stop sharing</button>
        </div>
      </template>
    </section>
  </div>
</template>

<style scoped>
.now { padding: 1.125rem; border-radius: var(--ds-radius-xl); background: var(--theme-accent); color: var(--theme-accent-ink); }
.now-label { font-size: 0.75rem; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; }
.steps { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0.25rem; list-style: none; padding: 0; margin: 0; }
.steps li { display: flex; flex-direction: column; gap: 0.375rem; font-size: 0.6875rem; font-weight: 700; }
.steps .dot { display: block; height: 0.375rem; border-radius: 999px; background: currentColor; opacity: 0.35; }
.steps .is-done .dot { opacity: 1; }
.btn-on { display: inline-flex; align-items: center; min-height: 2.75rem; padding: 0 1rem; border-radius: 999px; background: var(--ds-surface-raised); color: var(--ds-ink); font-size: 0.9375rem; font-weight: 800; }
.btn-main { display: flex; align-items: center; justify-content: center; min-height: 3.25rem; padding: 0 1.25rem; border-radius: 999px; background: var(--ds-surface-raised); color: var(--ds-ink); font-size: 1rem; font-weight: 800; }
.card .btn-main, .sheet .btn-main { background: var(--theme-accent); color: var(--theme-accent-ink); }
.btn-quiet { display: flex; align-items: center; justify-content: center; min-height: 2.75rem; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: var(--ds-surface-raised); color: var(--ds-ink); font-size: 0.9375rem; font-weight: 700; }
.look { overflow: hidden; border-radius: var(--ds-radius-l); background: var(--ds-surface-raised); color: var(--ds-ink); }
.look .btn-main { background: var(--theme-accent); color: var(--theme-accent-ink); }
.plate { display: inline-block; padding: 0.25rem 0.875rem; border: 2px solid var(--ds-ink); border-radius: 0.5rem; background: #fff; color: #16191b; font-size: 1.75rem; font-weight: 800; letter-spacing: 0.02em; white-space: nowrap; }
.far, .sheet { padding: 1rem; border-radius: var(--ds-radius-l); background: var(--ds-surface-raised); color: var(--ds-ink); }
.sheet li { padding-left: 1.25rem; position: relative; }
.sheet li::before { content: ''; position: absolute; left: 0.25rem; top: 0.5rem; width: 0.5rem; height: 0.5rem; border-radius: 999px; background: var(--ds-success); }
.switch { position: relative; flex: none; width: 3rem; height: 1.75rem; border-radius: 999px; background: var(--ds-line-strong); }
.switch i { position: absolute; top: 0.1875rem; left: 0.1875rem; width: 1.375rem; height: 1.375rem; border-radius: 999px; background: var(--ds-surface-raised); box-shadow: 0 1px 3px rgb(0 0 0 / 0.2); transition: left 0.15s; }
.switch.is-on { background: var(--ds-success); }
.switch.is-on i { left: 1.4375rem; }
.switch:focus-visible, .btn-on:focus-visible, .btn-main:focus-visible, .btn-quiet:focus-visible { outline: 2px solid var(--ds-focus); outline-offset: 2px; }
.card { padding: 1rem; border: 1px solid var(--theme-border, var(--ds-line)); border-radius: var(--ds-radius-l); background: var(--theme-surface, var(--ds-surface-raised)); color: var(--ds-ink); }
.then-h { font-size: 0.75rem; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; color: var(--ds-ink-muted); }
.then-row { display: flex; gap: 0.75rem; align-items: center; padding: 0.75rem 0; font-size: 0.875rem; }
.then-row + .then-row { border-top: 1px solid var(--ds-line); }
.link-url { overflow-wrap: anywhere; }
.link { padding: 0.625rem 0.75rem; border-radius: var(--ds-radius-m, 14px); background: var(--ds-surface-muted); font-size: 0.875rem; }
.sky { position: relative; padding-left: 4.25rem; }
.sky-bar { position: absolute; left: 3.25rem; top: 0; bottom: 0; width: 0.375rem; border-radius: 999px; background: linear-gradient(#f9d6a5, #9fd3f0 22%, #7ec0ea 62%, #f2a56b); }
.sky ol { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.625rem; }
.sky-row { position: relative; }
.sky-time { position: absolute; left: -4.25rem; width: 2.75rem; text-align: right; top: 0.75rem; font-size: 0.75rem; font-weight: 700; color: var(--ds-ink-muted); }
.sky-stop { display: block; padding: 0.75rem 0.875rem; border: 1px solid var(--ds-line); border-radius: var(--ds-radius-l); background: var(--ds-surface-raised); color: var(--ds-ink); font-size: 0.9375rem; }
.sky-stop.is-now { border: 2px solid var(--theme-accent); }
.sky-now { display: flex; align-items: center; gap: 0.5rem; margin-left: -4.25rem; font-size: 0.75rem; font-weight: 800; line-height: 1.1; color: var(--ds-ink); }
.sky-now span { width: 2.75rem; flex: none; text-align: right; }
.sky-now::after { content: ''; flex: 1; height: 2px; margin-left: 1.25rem; background: var(--theme-accent); }
.pill { display: inline-block; padding: 0.125rem 0.625rem; border-radius: 999px; background: var(--ds-surface-muted); font-size: 0.75rem; font-weight: 700; }
</style>
