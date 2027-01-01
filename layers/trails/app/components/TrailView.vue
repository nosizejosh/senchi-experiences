<script setup lang="ts">
/**
 * Looking for treasure (#128, D306): the camera with pins where the
 * treasures are, or a ring that turns with you when there's no camera (a
 * boat, near water, a laptop, "without the camera", or the phone said no).
 * Loaded on Start looking; the camera, place and compass start only on Allow.
 * On a walk the camera opens only once the phone knows where it is, and is
 * really off (its light goes out) near water or when that place is lost, old
 * or vague; its picture is blank while walking. Leaving stops everything.
 * Nothing seen here is sent anywhere. Guest: no Nuxt UI.
 */
import { TREASURE_KINDS, type GuestTrail, type Treasure } from '../../shared/utils/trail'
import { acrossOf, farWords as howFar, isOpen, laidAround, offScreen, pinsOn, pointWords, trailNow, wayWords, type Aim, type Fix, type Seen } from '../lib/trailView'
import { askMotion, closeCamera, openCamera, watchAim, watchPlace } from '../lib/trailSensors'
import { keepFound, treasurePhoto } from '../lib/trailKept'
import type { Clip, Recording } from '../lib/trailRecorder'

const props = defineProps<{ trail: GuestTrail }>()
const open = defineModel<boolean>('open', { required: true })
const found = defineModel<Set<string>>('found', { required: true })
const appName = useSiteBrand().name
const buzz = useBuzz()

const dialog = ref<HTMLDialogElement | null>(null)
const video = ref<HTMLVideoElement | null>(null)
const stage = ref<HTMLElement | null>(null)
const phase = ref<'ask' | 'look'>('ask')
const practice = ref(false)
/** They chose the camera, and the phone allowed it */
const wantsCamera = ref(false)
const running = ref(false)
const note = ref('')
const place = ref<'waiting' | 'on' | 'refused'>('waiting')
const fixes = shallowRef<Fix[]>([])
const aim = shallowRef<Aim | null>(null)
const clock = ref(new Date())
const practiceFound = ref<Set<string>>(new Set())
const laid = shallowRef<Treasure[] | null>(null)

const boat = computed(() => props.trail.mode === 'boat')
const treasures = computed(() => practice.value ? laid.value ?? [] : props.trail.treasures)
const byId = computed(() => new Map(treasures.value.map(t => [t.id, t])))
const got = computed(() => practice.value ? practiceFound.value : found.value)
const gotHere = computed(() => treasures.value.filter(t => got.value.has(t.id)).length)
const now = computed(() => trailNow({ mode: props.trail.mode, treasures: treasures.value, rules: props.trail.rules, fixes: fixes.value, heading: aim.value?.heading ?? null, found: got.value, at: clock.value, practice: practice.value }))
/** With or without the camera: the page promises the view closes while you walk */
const cover = computed(() => phase.value === 'look' ? now.value.cover : null)
/** Near water, or not sure where they are: the camera must be off, not hidden */
const mustBeOff = computed(() => cover.value === 'water' || cover.value === 'place')
const camera = computed(() => wantsCamera.value && running.value && !boat.value && !mustBeOff.value)
const shape = ref({ width: 390, height: 844 })
const film = ref({ width: 0, height: 0 })
const pins = computed(() => camera.value && aim.value && !cover.value ? pinsOn(now.value.seen, aim.value, shape.value, props.trail.rules.see, acrossOf(film.value, shape.value)) : [])
const aside = computed(() => offScreen(now.value.seen, pins.value))
const seenBy = computed(() => new Map(now.value.seen.map(s => [s.id, s])))
const nameOf = (id: string) => got.value.has(id) ? byId.value.get(id)!.name : byId.value.get(id)!.hint
const here = computed(() => now.value.here ? byId.value.get(now.value.here.id) ?? null : null)
/** Without a compass there is no left or right to give, only north and south */
const way = (s: Seen) => s.delta == null ? `To the ${pointWords(s.bearing)}` : wayWords(s.delta)
const canOpen = (s: Seen) => practice.value || s.here

/* Starting and stopping */
let stream: MediaStream | null = null
let stopPlace: (() => void) | null = null
let stopAim: (() => void) | null = null
let tick: ReturnType<typeof setInterval> | undefined
let turnNo = 0
let opening = false
let noCompass: ReturnType<typeof setTimeout> | undefined

async function startCamera () {
  if (opening || running.value) return
  const mine = turnNo
  opening = true
  try {
    const s = await openCamera()
    // Closed, put away, or no longer safe while the phone was asking: let it go at once
    if (mine !== turnNo || !open.value || mustBeOff.value || !wantsCamera.value || document.visibilityState === 'hidden') {
      closeCamera(s)
      return
    }
    // It may open while they are already walking
    s.getVideoTracks().forEach((t) => { t.enabled = cover.value !== 'walking' })
    closeCamera(stream)
    stream = s
    running.value = true
    await nextTick()
    if (video.value) {
      video.value.srcObject = s
      await video.value.play().catch(() => {})
      film.value = { width: video.value.videoWidth, height: video.value.videoHeight }
    }
  }
  catch {
    if (mine !== turnNo) return
    wantsCamera.value = false
    running.value = false
    note.value = 'Your camera is off, so here is the ring instead. It has the same treasures.'
  }
  finally {
    opening = false
    // What changed while it was opening (safe again, back on screen) had nothing to start
    if (mine === turnNo && canRun() && !running.value) startCamera()
  }
}
const canRun = () => open.value && wantsCamera.value && !mustBeOff.value && document.visibilityState === 'visible'
function stopCamera () {
  recording?.stop()
  closeCamera(stream)
  stream = null
  running.value = false
}
const FINDING = 'Still finding where you are. It\'s quicker under open sky.'
/** `withCamera` false: the ring. Straight from the tap: an iPhone gives its compass only then */
async function begin (withCamera: boolean) {
  const motion = askMotion()
  turnNo++
  note.value = ''
  phase.value = 'look'
  wantsCamera.value = withCamera && !boat.value
  place.value = 'waiting'
  clock.value = new Date()
  tick = setInterval(() => { clock.value = new Date() }, 2000)
  if (practice.value) {
    // Pretend to stand at the first treasure: practice never asks where you are
    const first = props.trail.treasures[0]!
    fixes.value = [{ lat: first.lat, lng: first.lng, accuracy: 5, speed: 0, at: Date.now() }]
    laid.value = laidAround(props.trail.treasures, first, aim.value?.heading ?? 0)
    place.value = 'on'
  }
  else {
    stopPlace = watchPlace({
      fix: (f) => {
        place.value = 'on'
        clock.value = new Date()
        fixes.value = [...fixes.value.filter(x => f.at - x.at < 12_000), f]
        if (note.value === FINDING) note.value = ''
      },
      // No place, no camera: nothing could close it at the water
      refused: () => {
        place.value = 'refused'
        fixes.value = []
        wantsCamera.value = false
        stopCamera()
      },
      lost: () => { if (!fixes.value.length) note.value = FINDING }
    })
  }
  const mine = turnNo
  const turning = await motion
  if (mine !== turnNo) return
  if (!turning && wantsCamera.value) {
    wantsCamera.value = false
    note.value = 'Your phone didn\'t share which way you face, so here is the ring instead. It has the same treasures.'
  }
  if (turning) {
    let first = true
    stopAim = watchAim((a) => {
      aim.value = a
      // Practice lays them out around the way you were facing
      if (first && practice.value) laid.value = laidAround(props.trail.treasures, props.trail.treasures[0]!, a.heading)
      first = false
      clearTimeout(noCompass)
    })
    // A laptop has a camera and no compass: pins would never come
    noCompass = setTimeout(() => {
      if (aim.value || !wantsCamera.value) return
      wantsCamera.value = false
      stopCamera()
      note.value = 'I can\'t tell which way this one faces, so here is the ring instead.'
    }, 12_000)
  }
  if (canRun()) await startCamera()
}
function stopAll () {
  turnNo++
  stopCamera()
  stopPlace?.()
  stopAim?.()
  stopPlace = stopAim = null
  clearInterval(tick)
  clearTimeout(noCompass)
  recording = null
  arming = false
  seconds.value = null
  clip.value = null
  fixes.value = []
  aim.value = null
  phase.value = 'ask'
  practice.value = false
  practiceFound.value = new Set()
  story.value = null
  note.value = ''
}
/* Unsafe: the camera goes off for real. Walking: its picture goes blank and comes straight back */
watch(cover, (c) => {
  if (c) recording?.stop()
  if (mustBeOff.value) stopCamera()
  else if (canRun()) startCamera()
  stream?.getVideoTracks().forEach((t) => { t.enabled = c !== 'walking' })
})
useEventListener(document, 'visibilitychange', () => {
  if (document.visibilityState === 'hidden') stopCamera()
  else if (phase.value === 'look' && canRun()) startCamera()
})

let opener: HTMLElement | null = null
function show () {
  opener = document.activeElement as HTMLElement | null
  dialog.value?.showModal()
  measure()
}
const measure = () => { if (stage.value) shape.value = { width: stage.value.clientWidth || innerWidth, height: stage.value.clientHeight || innerHeight } }
useEventListener('resize', measure)
watch(open, (o) => { if (o) show(); else dialog.value?.close() })
onMounted(() => { if (open.value) show() })
onBeforeUnmount(stopAll)
function onClose () {
  stopAll()
  open.value = false
  opener?.focus()
}
/** Esc closes the story or the clip first, then the view */
function onCancel (e: Event) {
  if (story.value) { e.preventDefault(); story.value = null }
  else if (clip.value) { e.preventDefault(); clip.value = null }
}

/* A treasure's story */
const story = ref<Treasure | null>(null)
const storyBox = ref<HTMLElement | null>(null)
const photoOff = ref(false)
async function read (t: Treasure) {
  recording?.stop()
  photoOff.value = false
  story.value = t
  if (!got.value.has(t.id)) {
    const next = new Set([...got.value, t.id])
    if (practice.value) practiceFound.value = next
    else {
      found.value = next
      keepFound(props.trail.slug, next)
    }
    buzz('pick')
  }
  await nextTick()
  storyBox.value?.focus()
}
function tapPin (id: string) {
  const s = seenBy.value.get(id)
  const t = byId.value.get(id)
  if (!s || !t) return
  if (canOpen(s)) read(t)
  else note.value = isOpen(t, clock.value) ? `${nameOf(id)}: ${howFar(s.metres)} away. Walk to it and it opens.` : `${nameOf(id)} is open ${t.opens} to ${t.closes}.`
}

/* The clip (#129) */
let recording: Recording | null = null
/** Record tapped, its code still loading: a second tap must not start a second one */
let arming = false
const seconds = ref<number | null>(null)
const clip = shallowRef<Clip | null>(null)
async function record () {
  if (recording) {
    recording.stop()
    return
  }
  if (arming) return
  arming = true
  note.value = ''
  const mine = turnNo
  const code = await import('../lib/trailRecorder').catch(() => null)
  arming = false
  if (mine !== turnNo) return
  if (!code) {
    note.value = 'Recording didn\'t load. Try again with a signal.'
    return
  }
  if (!video.value || !camera.value || cover.value) return
  seconds.value = 0
  recording = code.recordClip({
    video: video.value,
    shape: shape.value,
    pins: () => pins.value.map(p => ({ ...p, label: got.value.has(p.id) ? byId.value.get(p.id)!.name : byId.value.get(p.id)!.hint, found: got.value.has(p.id) })),
    words: { title: props.trail.title, line: `${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} · ${appName}` },
    seconds: props.trail.rules.clipSeconds,
    tick: (s) => { if (seconds.value !== Math.floor(s)) seconds.value = Math.floor(s) },
    done: (c) => {
      // Closed while it was finishing: closing throws it away
      if (mine !== turnNo) return
      recording = null
      seconds.value = null
      if (c) clip.value = c
      else note.value = 'That clip was too short to keep. Try again.'
    }
  })
  if (!recording) {
    seconds.value = null
    note.value = 'This browser can\'t record a clip.'
  }
}

/* The ring: distance out from the middle, squashed so near ones spread and far ones stay on it */
const dots = computed(() => now.value.seen.map((s) => {
  const a = (s.bearing - (aim.value?.heading ?? 0)) * Math.PI / 180
  const r = 14 + 32 * Math.sqrt(Math.min(1, s.metres / props.trail.rules.see))
  return { id: s.id, left: 50 + r * Math.sin(a), top: 50 - r * Math.cos(a), state: s.found ? 'found' as const : canOpen(s) ? 'open' as const : 'sealed' as const }
}))
const lead = computed(() => {
  if (here.value) return `${got.value.has(here.value.id) ? here.value.name : 'Something'} is right here`
  const n = now.value.next
  if (!n) return 'You\'ve found them all'
  return `${way(n)}, ${howFar(n.metres)}`
})
const away = computed(() => !practice.value && now.value.awayMetres != null && now.value.awayMetres > 1000)
</script>

<template>
  <dialog ref="dialog" class="view" :aria-label="trail.title" @close="onClose" @cancel="onCancel">
    <div ref="stage" class="stage">
      <!-- Asking: what it uses and what happens to it, before the phone's own questions -->
      <div v-if="phase === 'ask'" class="page">
        <div class="bar"><b>{{ trail.title }}</b><button type="button" class="round is-light" aria-label="Close" @click="open = false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button></div>
        <h2 class="mt-4 text-2xl font-extrabold">{{ boat ? 'Open the stories as you pass them?' : 'Look through your camera?' }}</h2>
        <ul class="asks mt-3">
          <li v-if="!boat"><b>Your camera</b>, to show the treasures where they are. Nothing it sees leaves your phone, and it has no sound.</li>
          <li><b>Where you are</b>, to know when you've reached one. It's worked out on your phone and never sent or kept.</li>
          <li><b>Which way you face</b>, so left is left.</li>
        </ul>
        <button v-if="!boat" type="button" class="btn-main mt-5" @click="begin(true)">Allow and start</button>
        <button type="button" :class="boat ? 'btn-main mt-5' : 'btn-quiet mt-2.5'" @click="begin(false)">{{ boat ? 'Allow and start' : 'Start without the camera' }}</button>
        <button type="button" class="btn-link mt-2" @click="practice = true; begin(!boat)">Not there yet? Practise where you are</button>
      </div>

      <template v-else>
        <!-- Through the camera (A) -->
        <template v-if="camera">
          <video v-show="!cover" ref="video" class="feed" playsinline muted autoplay aria-hidden="true" />
          <div v-if="!cover" class="pins">
            <button v-for="p in pins" :key="p.id" type="button" class="pin" :style="{ left: `${p.x * 100}%`, top: `${p.y * 100}%`, '--k': p.size }" @click="tapPin(p.id)">
              <TrailGem class="pin-gem" :state="got.has(p.id) ? 'found' : canOpen(seenBy.get(p.id)!) ? 'open' : 'sealed'" />
              <span class="pin-name"><span class="pin-what">{{ nameOf(p.id) }}</span><span class="flex-none">&nbsp;· {{ howFar(seenBy.get(p.id)!.metres) }}</span></span>
            </button>
            <p v-if="aside.left" class="side is-left">← {{ aside.left }} to your left</p>
            <p v-if="aside.right" class="side is-right">{{ aside.right }} to your right →</p>
            <p v-if="!aim" class="side is-mid">Move your phone in a figure of eight to wake its compass</p>
          </div>
        </template>

        <!-- The ring (B): a boat, near water, no camera, no compass -->
        <div v-else class="page is-ring">
          <p v-if="note" class="note mb-4" role="status">{{ note }}</p>
          <div v-if="cover === 'water'" class="water" role="status">
            <p class="text-xl font-extrabold leading-tight">You're near the water, so the camera is off</p>
            <p class="mt-1">Step back from the edge before you read.</p>
          </div>
          <p v-else-if="cover === 'place' && place === 'on'" class="mb-3 font-bold" role="status">I'm not sure where you are right now{{ wantsCamera ? ', so the camera is off' : '' }}. It's quicker under open sky.</p>
          <p v-else-if="wantsCamera && place === 'waiting'" role="status">I'll open your camera once I know where you are.</p>
          <p v-else-if="wantsCamera && !running" role="status" class="pt-16 text-center">Opening your camera…</p>
          <template v-if="place === 'refused'">
            <p class="text-xl font-extrabold">I can't tell where you are</p>
            <p class="mt-1">Location is off for this site, so nothing can open and your camera stays off. Turn it on in your browser's settings for this page, then start again.</p>
          </template>
          <p v-else-if="!now.seen.length && place === 'waiting'" role="status" class="mt-2">Finding where you are…</p>
          <template v-else-if="away">
            <p class="text-xl font-extrabold">The trail is {{ howFar(now.awayMetres!) }} from here</p>
            <p class="mt-1">Come back to this page on the day, or close this and choose Practise where you are.</p>
          </template>
          <template v-else>
            <p class="lead" aria-live="polite">{{ lead }}</p>
            <div class="around" aria-hidden="true">
              <i class="around-line" />
              <svg v-if="aim" class="me" viewBox="0 0 24 24"><path d="M12 3l7 17-7-4-7 4z" /></svg>
              <svg v-else class="me" viewBox="0 0 24 24"><circle cx="12" cy="12" r="6" /></svg>
              <TrailGem v-for="d in dots" :key="d.id" class="dot" :state="d.state" :style="{ left: `${d.left}%`, top: `${d.top}%` }" />
            </div>
            <p v-if="!aim" class="text-center text-sm">North is up: this phone gives no compass.</p>
            <ul class="mt-2">
              <li v-for="s in now.seen" :key="s.id" class="line">
                <span class="min-w-0 flex-1"><b>{{ nameOf(s.id) }}</b><br><span class="text-sm">{{ way(s) }}, {{ howFar(s.metres) }}<template v-if="!s.open"> · open {{ byId.get(s.id)!.opens }} to {{ byId.get(s.id)!.closes }}</template></span></span>
                <button v-if="canOpen(s)" type="button" class="btn-small" :aria-label="`${got.has(s.id) ? 'Read again' : 'Open it'}: ${nameOf(s.id)}`" @click="read(byId.get(s.id)!)">{{ got.has(s.id) ? 'Read again' : 'Open it' }}</button>
              </li>
            </ul>
          </template>
        </div>

        <div class="bar is-over">
          <p class="chip">{{ practice ? 'Practice · ' : '' }}{{ gotHere }} of {{ treasures.length }} found</p>
          <button type="button" class="round" aria-label="Close" @click="open = false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
        </div>

        <!-- What's here, or what's next; Record -->
        <div v-if="camera && !cover" class="foot">
          <template v-if="place === 'on'">
            <p class="text-lg font-extrabold leading-snug" aria-live="polite">{{ away ? `The trail is ${howFar(now.awayMetres!)} from here` : lead }}</p>
            <p v-if="here" class="text-sm">{{ TREASURE_KINDS[here.kind] }} · {{ nameOf(here.id) }}</p>
            <p v-else-if="practice" class="text-sm">Stand somewhere safe, then tap any treasure to open it.</p>
            <p v-else-if="now.next && !away" class="text-sm">{{ nameOf(now.next.id) }}</p>
          </template>
          <div class="mt-3 flex items-center gap-2.5">
            <button v-if="here" type="button" class="btn-main flex-1" @click="read(here)">{{ got.has(here.id) ? 'Read again' : 'Open it' }}</button>
            <button v-else type="button" class="btn-quiet flex-1" @click="wantsCamera = false; stopCamera()">Use the ring instead</button>
            <button type="button" class="rec" :class="{ 'is-on': seconds != null }" :aria-label="seconds == null ? `Record a clip, up to ${trail.rules.clipSeconds} seconds, no sound` : 'Stop recording'" @click="record"><i aria-hidden="true" /></button>
          </div>
          <p v-if="seconds != null" class="mt-2 text-sm font-bold" role="timer">Recording 0:{{ String(seconds).padStart(2, '0') }} of 0:{{ trail.rules.clipSeconds }}</p>
        </div>
        <p v-if="note && camera" class="note is-over-picture" role="status">{{ note }}</p>
      </template>

      <!-- The story -->
      <div v-if="story" ref="storyBox" class="story" role="region" :aria-label="story.name" tabindex="-1" :inert="cover === 'walking'">
        <p v-if="cover === 'water'" class="edge mb-3">You're near the water. Step back from the edge before you read.</p>
        <div class="flex items-center gap-3"><TrailGem state="found" /><p><b class="text-xl leading-tight">{{ story.name }}</b><br><span class="text-sm">{{ TREASURE_KINDS[story.kind] }} · {{ gotHere }} of {{ treasures.length }} found</span></p></div>
        <figure v-if="story.photo && !photoOff" class="mt-3"><img :src="treasurePhoto(story.photo.src)" :alt="story.photo.alt" class="story-pic" @error="photoOff = true"><figcaption v-if="story.photo.credit" class="mt-1 text-[0.8125rem]">{{ story.photo.credit }}</figcaption></figure>
        <p class="mt-3 whitespace-pre-line leading-relaxed">{{ story.story }}</p>
        <p v-if="story.opens" class="mt-2 text-sm">Open {{ story.opens }} to {{ story.closes }}.</p>
        <audio v-if="story.audio" class="mt-3 w-full" controls preload="none" :src="story.audio" :aria-label="`Hear ${story.name}`" />
        <button type="button" class="btn-main mt-4" @click="story = null">Keep looking</button>
      </div>
      <LazyTrailClip v-if="clip" :clip="clip" :name="`${trail.slug}-treasure`" :words="`Look what I found on ${trail.title}`" :path="`/experiences/${trail.slug}`" :near-water="cover === 'water'" :inert="cover === 'walking'" @close="clip = null" />
      <!-- Over everything, a story and a clip too -->
      <div v-if="cover === 'walking'" class="cover" role="status">
        <p class="text-3xl font-extrabold leading-tight">Eyes up while you walk</p>
        <p class="mt-2">Stop somewhere safe and it all comes back.</p>
        <button type="button" class="round cover-close" aria-label="Close the trail" @click="open = false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.view { width: 100vw; max-width: 100vw; height: 100dvh; max-height: 100dvh; margin: 0; padding: 0; border: 0; background: #fff; color: var(--ds-ink); overflow: hidden; }
.stage { position: relative; height: 100%; overflow: hidden; }
.page { height: 100%; overflow-y: auto; max-width: 32rem; margin: 0 auto; padding: 0.875rem 1rem 2rem; }
.is-ring { padding-top: 4.75rem; }
.bar { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; }
.is-over { position: absolute; inset: 0 0 auto; padding: 0.875rem 1rem; pointer-events: none; }
.is-over > * { pointer-events: auto; }
.chip { padding: 0.5rem 0.875rem; border-radius: 999px; background: rgb(20 24 22 / 0.86); color: #fff; font-size: 0.875rem; font-weight: 700; }
.round { display: grid; place-items: center; flex: none; width: 2.75rem; height: 2.75rem; border-radius: 999px; background: rgb(20 24 22 / 0.86); color: #fff; }
.round.is-light { background: var(--ds-surface-muted); color: var(--ds-ink); }
.round svg { width: 1.25rem; height: 1.25rem; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; }
.asks { list-style: none; margin-bottom: 0; padding: 0; display: grid; gap: 0.75rem; }
.feed { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; background: #111; }
.pins { position: absolute; inset: 0; overflow: hidden; }
.pin { position: absolute; display: flex; flex-direction: column; align-items: center; gap: 0.375rem; min-width: 2.75rem; min-height: 2.75rem; transform: translate(-50%, -1.75rem); }
.pin-gem { width: calc(3.5rem * var(--k)); height: calc(3.5rem * var(--k)); box-shadow: 0 3px 10px rgb(0 0 0 / 0.35); }
.pin-what { overflow: hidden; text-overflow: ellipsis; }
.pin-name { display: flex; max-width: 13rem; white-space: nowrap; padding: 0.25rem 0.625rem; border-radius: 999px; background: rgb(20 24 22 / 0.86); color: #fff; font-size: 0.8125rem; font-weight: 700; }
.side { position: absolute; bottom: 12.5rem; padding: 0.375rem 0.75rem; border-radius: 999px; background: rgb(20 24 22 / 0.86); color: #fff; font-size: 0.8125rem; font-weight: 700; }
.is-left { left: 0.75rem; }
.is-right { right: 0.75rem; }
.is-mid { left: 1rem; right: 1rem; text-align: center; border-radius: var(--ds-radius-m); }
.cover { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; padding: 2rem; background: #222; color: #fff; }
.cover-close { position: absolute; right: 1rem; top: 0.875rem; }
.edge { padding: 0.625rem 0.875rem; border-radius: var(--ds-radius-m); background: var(--ds-calm); font-weight: 700; }
.water { margin-bottom: 1rem; padding: 1rem; border-radius: var(--ds-radius-l); background: var(--ds-calm); color: var(--ds-ink); }
.lead { font-size: 1.375rem; font-weight: 800; text-align: center; }
.around { position: relative; width: min(100%, 19rem); aspect-ratio: 1; margin: 0.875rem auto; border-radius: 999px; background: var(--ds-calm); overflow: hidden; }
.around-line { position: absolute; inset: 20%; border: 2px dashed #74b5b2; border-radius: 999px; }
.me { position: absolute; left: 50%; top: 50%; width: 2.25rem; height: 2.25rem; transform: translate(-50%, -50%); fill: var(--ds-lagoon-deep); }
.dot { position: absolute; width: 2rem; height: 2rem; transform: translate(-50%, -50%); }
.line { display: flex; align-items: center; gap: 0.75rem; padding: 0.75rem 0; border-top: 1px solid var(--ds-line); }
.foot { position: absolute; inset: auto 0 0; padding: 1rem 1rem 1.25rem; border-radius: var(--ds-radius-xl) var(--ds-radius-xl) 0 0; background: #fff; }
.btn-main, .btn-quiet { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 3.25rem; padding: 0 1.25rem; border-radius: 999px; font-weight: 800; }
.btn-main { background: var(--ds-primary); color: var(--ds-on-primary); }
.btn-quiet { border: 1px solid var(--ds-line-strong); background: #fff; color: var(--ds-ink); font-weight: 700; }
.btn-small { flex: none; min-height: 2.75rem; padding: 0 1rem; border-radius: 999px; background: var(--ds-primary); color: var(--ds-on-primary); font-size: 0.9375rem; font-weight: 700; }
.btn-link { display: block; width: 100%; min-height: 2.75rem; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }
.rec { display: grid; place-items: center; flex: none; width: 3.25rem; height: 3.25rem; border: 3px solid var(--ds-ink); border-radius: 999px; background: #fff; }
.rec i { width: 1.625rem; height: 1.625rem; border-radius: 999px; background: var(--ds-danger); }
.rec.is-on i { width: 1.25rem; height: 1.25rem; border-radius: 4px; }
.is-over-picture { position: absolute; left: 1rem; right: 1rem; top: 4.25rem; }
.note { padding: 0.625rem 0.875rem; border-radius: var(--ds-radius-m); background: #222; color: #fff; font-size: 0.875rem; font-weight: 600; }
.story { position: absolute; inset: auto 0 0; max-height: 88%; overflow-y: auto; padding: 1.125rem 1rem 1.25rem; border-radius: var(--ds-radius-xl) var(--ds-radius-xl) 0 0; background: #fff; box-shadow: 0 -6px 24px rgb(0 0 0 / 0.24); }
.story:focus { outline: none; }
.story-pic { display: block; width: 100%; height: 11rem; object-fit: cover; border-radius: var(--ds-radius-l); background: var(--ds-surface-muted); }
.view :is(button):focus-visible { outline: 3px solid var(--ds-focus); outline-offset: 2px; }
</style>
