<script setup lang="ts">
/**
 * Filming in a hunt (#1337, D526; canvas "Hunts by the ticket", a clip in a
 * hunt): the phone's camera, a clip with the hunt's own frame, then the
 * trail's sheet to share or save it (D307). Opened by a tap, and the camera
 * is off the moment it closes or the page is hidden. Nothing here sends
 * anything: `shared` is the page's to count. Guest: no Nuxt UI.
 */
import { closeCamera, openCamera } from '../lib/trailSensors'
import type { Clip, Recording } from '../lib/trailRecorder'

const props = defineProps<{ title: string, team: string, seconds: number }>()
const emit = defineEmits<{ close: [], shared: [] }>()
const appName = useSiteBrand().name

/** Along the bottom of the clip, and of the screen while it is filmed */
const frame = { title: [props.title, props.team].filter(Boolean).join(', '), line: `${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })} · ${appName}` }

const dialog = ref<HTMLDialogElement | null>(null)
const stage = ref<HTMLElement | null>(null)
const video = ref<HTMLVideoElement | null>(null)
const on = ref(false)
const note = ref('')
const clip = shallowRef<Clip | null>(null)
const taken = ref<number | null>(null)
let stream: MediaStream | null = null
let recording: Recording | null = null
let arming = false
/** Goes up when the camera is turned off: what was started before it and ends after it is thrown away */
let turn = 0
/** They said no, or there is none: asked again only by a tap */
let refused = false

function off() {
  turn++
  recording?.stop()
  recording = null
  arming = false
  taken.value = null
  closeCamera(stream)
  stream = null
  on.value = false
}
async function start() {
  if (stream || clip.value || document.hidden) return
  refused = false
  const mine = ++turn
  note.value = ''
  try {
    const s = await openCamera()
    if (mine !== turn) return closeCamera(s)
    stream = s
    if (!video.value) return off()
    video.value.srcObject = s
    await video.value.play()
    on.value = true
  }
  catch {
    if (mine !== turn) return
    off()
    refused = true
    note.value = 'I can\'t use your camera. Allow it for this site in your phone\'s settings, then try again.'
  }
}
async function record() {
  if (recording) return recording.stop()
  if (arming || !on.value) return
  arming = true
  note.value = ''
  const mine = turn
  // Its sheet too: with no signal by then, a finished clip would have nowhere to go
  const code = await Promise.all([import('../lib/trailRecorder'), import('./TrailClip.vue')]).then(([r]) => r, () => null)
  if (mine !== turn) return
  arming = false
  if (!code) {
    note.value = 'Recording didn\'t load. Try again with a signal.'
    return
  }
  taken.value = 0
  recording = code.recordClip({
    video: video.value!,
    shape: { width: stage.value?.clientWidth || innerWidth, height: stage.value?.clientHeight || innerHeight },
    pins: () => [],
    words: frame,
    seconds: props.seconds,
    tick: (s) => { if (taken.value !== Math.floor(s)) taken.value = Math.floor(s) },
    done: (c) => {
      if (mine !== turn) return
      off()
      if (c) clip.value = c
      else {
        start()
        note.value = 'That clip was too short to keep. Try again.'
      }
    }
  })
  if (!recording) {
    taken.value = null
    note.value = 'This browser can\'t record a clip.'
  }
}
function again() {
  clip.value = null
  start()
}
/* Esc throws the clip away first, then closes */
function onCancel(e: Event) {
  if (!clip.value) return
  e.preventDefault()
  again()
}
useEventListener(document, 'visibilitychange', () => {
  if (document.visibilityState !== 'hidden') {
    if (!refused) start()
  }
  // A call or a locked screen while it films: what there is so far is kept
  else if (recording) {
    recording.stop()
    closeCamera(stream)
  }
  else off()
})
let opener: HTMLElement | null = null
onMounted(() => {
  opener = document.activeElement as HTMLElement | null
  dialog.value?.showModal()
  start()
})
onBeforeUnmount(() => {
  off()
  opener?.focus()
})
</script>

<template>
  <dialog ref="dialog" class="view" aria-label="Film a clip" @close="emit('close')" @cancel="onCancel">
    <div ref="stage" class="stage">
      <video v-show="!clip" ref="video" class="film" playsinline muted aria-label="Your camera" />
      <div v-if="!clip" class="bar">
        <p class="chip">Look around you before you walk</p>
        <button type="button" class="round" aria-label="Close the camera" @click="dialog?.close()"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
      </div>
      <div v-if="!clip" class="foot">
        <div class="frame"><p class="font-bold">{{ frame.title }}</p><p class="text-sm">{{ frame.line }}</p></div>
        <div class="deck">
          <p v-if="note" class="text-center text-sm font-bold" role="status">{{ note }}</p>
          <button v-if="note && !on" type="button" class="again" @click="start">Try again</button>
          <template v-else>
            <button type="button" class="rec" :class="{ 'is-on': taken != null }" :disabled="!on" :aria-label="taken == null ? `Record a clip, up to ${seconds} seconds, no sound` : 'Stop recording'" @click="record"><i aria-hidden="true" /></button>
            <p class="text-sm font-bold" role="timer">{{ taken == null ? `Up to ${seconds} seconds` : `${taken} of ${seconds} seconds` }}</p>
          </template>
        </div>
      </div>
      <LazyTrailClip v-if="clip" hunt :clip="clip" name="hunt" :words="`Our treasure hunt, ${title}`" path="/" @shared="emit('shared')" @close="again" />
    </div>
  </dialog>
</template>

<style scoped>
.view { width: 100vw; max-width: 100vw; height: 100dvh; max-height: 100dvh; margin: 0; padding: 0; border: 0; background: #141816; color: #fff; overflow: hidden; }
.stage { position: relative; height: 100%; overflow: hidden; }
.film { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.bar { position: absolute; top: 0; left: 0; right: 0; display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.875rem 1rem; }
.chip { padding: 0.375rem 0.75rem; border-radius: 999px; background: rgb(20 24 22 / 0.82); font-size: 0.875rem; font-weight: 700; }
.round { display: grid; place-items: center; flex: none; width: 3rem; height: 3rem; border-radius: 999px; background: rgb(20 24 22 / 0.82); }
.round svg { width: 1.25rem; height: 1.25rem; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; }
.foot { position: absolute; left: 0; right: 0; bottom: 0; }
.frame { padding: 0.75rem 1rem; background: rgb(20 24 22 / 0.82); }
.deck { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.5rem; min-height: 9.375rem; padding: 1rem 1rem calc(1rem + env(safe-area-inset-bottom)); background: #141816; }
.rec { display: grid; place-items: center; width: 4.5rem; height: 4.5rem; border: 4px solid #fff; border-radius: 999px; }
.rec i { width: 3.25rem; height: 3.25rem; border-radius: 999px; background: var(--ds-hibiscus); }
.rec.is-on i { width: 1.75rem; height: 1.75rem; border-radius: 7px; }
.rec:disabled { opacity: 0.5; }
.again { min-height: 3rem; padding: 0 1.25rem; border: 1px solid #fff; border-radius: 999px; font-weight: 700; }
button:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
</style>
