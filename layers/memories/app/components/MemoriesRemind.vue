<script setup lang="ts">
/**
 * Remind me on this phone (#133, D211): one note on the first anniversary
 * of the trip's last day, "One year ago today". Asked for only when tapped
 * (D37), through the reminders' own worker (/push/sw.js, scoped to /push/,
 * as the booking page's reminders, D149). On an iPhone in a Safari tab it
 * says to add the app to the Home Screen first. Loaded only when opened.
 */
import { useMemoriesApi } from '../composables/useMemories'

const props = defineProps<{ code: string }>()
const emit = defineEmits<{ close: [] }>()
const api = useMemoriesApi(props.code)
const dlg = ref<HTMLDialogElement | null>(null)

const key = String(useRuntimeConfig().public.pushKey || '')
type State = 'none' | 'iphone' | 'off' | 'on' | 'blocked' | 'busy'
const state = ref<State>('off')
const note = ref<string | null>(null)
const ON_KEY = `senchi:album-remind:${props.code}`
const PUSH_SW = '/push/sw.js'
const PUSH_SCOPE = '/push/'

const isIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const installed = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true
const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
function keyBytes(k: string) {
  const b = atob(k.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - k.length % 4) % 4))
  return Uint8Array.from(b, c => c.charCodeAt(0))
}
const remembered = () => {
  try {
    return localStorage.getItem(ON_KEY) === '1'
  }
  catch {
    return false
  }
}
function remember(on: boolean) {
  try {
    if (on) localStorage.setItem(ON_KEY, '1')
    else localStorage.removeItem(ON_KEY)
  }
  catch { /* shows off next time; turning it on again is harmless */ }
}

onMounted(() => {
  dlg.value?.showModal()
  if (!key) state.value = 'none'
  else if (!canPush()) state.value = isIphone() && !installed() ? 'iphone' : 'none'
  else if (Notification.permission === 'denied') state.value = 'blocked'
  else state.value = Notification.permission === 'granted' && remembered() ? 'on' : 'off'
})

async function worker() {
  const reg = await navigator.serviceWorker.register(PUSH_SW, { scope: PUSH_SCOPE })
  if (reg.active) return reg
  const w = reg.installing ?? reg.waiting
  await new Promise<void>((resolve, reject) => {
    if (!w) return resolve()
    const timer = setTimeout(() => reject(new Error('The reminders worker did not start')), 15_000)
    w.addEventListener('statechange', () => {
      if (w.state === 'activated') {
        clearTimeout(timer)
        resolve()
      }
      else if (w.state === 'redundant') {
        clearTimeout(timer)
        reject(new Error('The reminders worker did not install'))
      }
    })
  })
  return reg
}

async function turnOn() {
  note.value = null
  state.value = 'busy'
  try {
    const answer = await Notification.requestPermission()
    if (answer !== 'granted') {
      state.value = answer === 'denied' ? 'blocked' : 'off'
      return
    }
    const reg = await worker()
    const sub = await reg.pushManager.getSubscription() ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) })
    await $fetch(`/api/memories/${props.code}/remind`, { method: 'POST', headers: api.headers(), body: { subscription: sub.toJSON() } })
    remember(true)
    state.value = 'on'
    note.value = 'Done. A year after the trip I\'ll send one note to this phone, and nothing else.'
  }
  catch (e: unknown) {
    state.value = 'off'
    const err = e as { data?: { statusMessage?: string }, statusMessage?: string }
    note.value = err?.data?.statusMessage || err?.statusMessage || (navigator.onLine ? 'I couldn\'t turn it on just now. Try again in a moment.' : 'No signal. Try again when you\'re back online.')
  }
}
async function turnOff() {
  note.value = null
  state.value = 'busy'
  try {
    const reg = await navigator.serviceWorker.getRegistration(PUSH_SCOPE)
    const sub = reg ? await reg.pushManager.getSubscription() : null
    if (sub) await $fetch(`/api/memories/${props.code}/remind`, { method: 'DELETE', headers: api.headers(), body: { endpoint: sub.endpoint } })
    remember(false)
    state.value = 'off'
    note.value = 'Off. No note will come to this phone.'
  }
  catch {
    state.value = 'on'
    note.value = navigator.onLine ? 'I couldn\'t turn it off just now. Try again in a moment.' : 'No signal. Try again when you\'re back online.'
  }
}
</script>

<template>
  <dialog ref="dlg" class="m-sheet" aria-labelledby="m-remind-h" @close="emit('close')" @click.self="dlg?.close()">
    <div class="p-5">
      <h2 id="m-remind-h" class="font-heading text-xl font-extrabold" tabindex="-1" autofocus>A note in a year</h2>
      <p class="mt-1.5 text-sm">On the first anniversary of the trip I'll send one note to this phone, "One year ago today", with how many memories are waiting. Nothing else, and no name.</p>
      <p v-if="state === 'iphone'" class="note mt-3">On iPhone, notes come only to the app on your Home Screen (Share, then Add to Home Screen). The app keeps its own sign-in: open the group's link in it, join again with the same number (you stay the same person, and this phone keeps the album), then open Memories there and turn this on.</p>
      <p v-else-if="state === 'blocked'" class="note mt-3">Notifications are blocked for this site. To get the note, allow them in your browser's settings for this site.</p>
      <p v-else-if="state === 'none'" class="note mt-3">This phone's browser can't take the note.</p>
      <template v-else>
        <button v-if="state === 'on'" type="button" class="btn2 mt-4 w-full" @click="turnOff">Turn off the note</button>
        <button v-else type="button" class="btn mt-4 w-full" :disabled="state === 'busy'" @click="turnOn">{{ state === 'busy' ? 'One moment…' : 'Remind me on this phone' }}</button>
      </template>
      <p class="note mt-2" role="status">{{ note }}</p>
      <button type="button" class="btn2 mt-3 w-full" @click="dlg?.close()">Close</button>
    </div>
  </dialog>
</template>

<style scoped>
.m-sheet { width: 100%; max-width: 28rem; margin: auto auto 0; padding: 0; border: 0; border-radius: 28px 28px 0 0; background: #fff; color: var(--ds-ink); }
@media (min-width: 640px) { .m-sheet { margin: auto; border-radius: 24px; } }
.m-sheet::backdrop { background: rgb(34 34 34 / 0.45); }
.note { font-size: 0.8125rem; line-height: 1.4; color: var(--ds-ink-muted); }
.btn { display: inline-flex; align-items: center; justify-content: center; min-height: 52px; border: 0; border-radius: 999px; background: var(--theme-accent, var(--ds-ink)); color: var(--theme-accent-ink, #fff); font-weight: 800; }
.btn:disabled { opacity: 0.6; }
.btn2 { display: inline-flex; align-items: center; justify-content: center; min-height: 48px; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-weight: 700; color: var(--ds-ink); }
button:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
h2:focus { outline: none; }
</style>
