<script setup lang="ts">
/**
 * Remind me on this phone (#246, D149): reminders as notifications, two days
 * (System → Reminders, sent with the booking as `days`, #660)
 * before the trip and before the balance is due. Asked for only when tapped
 * (D37) and never needed to book or pay; WhatsApp and email stay the main
 * messages (D10). Shows only where the phone can do it: a browser with push,
 * an installed app on iPhone (iOS 16.4+), and a key set on the server. On an
 * iPhone in a Safari tab it says to add the app to the Home Screen first.
 * The phone keeps the codes of bookings it turned on (localStorage); the
 * server keeps this phone's push address for the booking until "Turn off",
 * the push service ending it, or the guest being forgotten.
 * The words come with the page (#853): on most phones they are the biggest
 * thing on the first screen, and drawn only once the script had arrived they
 * put its largest paint at 3.3 s. The server can't know whether the browser
 * takes notifications, so it says what nearly every one does, by the phone's
 * own name for itself; mounted, this corrects it, and only then can the
 * button be tapped.
 */
const props = defineProps<{ code: string, token: string, days: number }>()
/** "two days", "a day": how far ahead reminders go */
const ahead = computed(() => props.days === 1 ? 'a day' : `${['', '', 'two', 'three', 'four', 'five', 'six', 'seven'][props.days] ?? props.days} days`)

const key = String(useRuntimeConfig().public.pushKey || '')
type State = 'hidden' | 'iphone' | 'off' | 'on' | 'blocked' | 'busy'
/** The server's guess, sent with the page so the browser starts from the same words */
const state = useState<State>(`reminders-${props.code}`, () => !key ? 'hidden' : /iPhone|iPad|iPod/.test(import.meta.server ? useRequestHeader('user-agent') ?? '' : navigator.userAgent) ? 'iphone' : 'off')
/** What this browser can do is known: until then the button waits, like the page's others (#52) */
const known = ref(false)
const note = ref<string | null>(null)

const isIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const installed = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true
const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

/** The server's key in the form the browser wants */
function keyBytes(k: string) {
  const b = atob(k.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - k.length % 4) % 4))
  return Uint8Array.from(b, c => c.charCodeAt(0))
}

/**
 * Reminders have a service worker of their own, scoped to /push/ where no page
 * lives, so the app's worker and its caches stay as they are (docs/code/28)
 */
const PUSH_SW = '/push/sw.js'
const PUSH_SCOPE = '/push/'

async function current() {
  const reg = await navigator.serviceWorker.getRegistration(PUSH_SCOPE)
  return reg ? reg.pushManager.getSubscription() : null
}

/** The reminders' worker, registered on the tap, once it can take a subscription */
async function pushWorker() {
  const reg = await navigator.serviceWorker.register(PUSH_SW, { scope: PUSH_SCOPE })
  if (reg.active) return reg
  const w = reg.installing ?? reg.waiting
  await new Promise<void>((resolve, reject) => {
    if (!w) return resolve()
    // Never stuck on "One moment…": a worker that fails to install, or takes over 15 seconds, is an error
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

/** Which bookings this phone turned reminders on for: one push address serves them all, so it's kept per booking */
const ON_KEY = 'senchi:reminders'
function onList(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(ON_KEY) || '[]')
    return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []
  }
  catch {
    return []
  }
}
function remember(on: boolean) {
  try {
    const rest = onList().filter(c => c !== props.code)
    localStorage.setItem(ON_KEY, JSON.stringify(on ? [...rest, props.code].slice(-20) : rest))
  }
  catch { /* private mode: it shows off next time, and turning it on again is harmless */ }
}

onMounted(async () => {
  await look()
  known.value = true
})
/** What this browser can do, and whether this booking's reminders are on here */
async function look() {
  if (!key) return
  if (!canPush()) {
    // iPhone gives notifications only to an app on the Home Screen
    state.value = isIphone() && !installed() ? 'iphone' : 'hidden'
    return
  }
  if (Notification.permission === 'denied') {
    state.value = 'blocked'
    return
  }
  try {
    // On for this booking on this phone: permission, a push address, and this booking turned on here.
    // Told to the server again quietly (no prompt), so a phone it had ended shows Remind me, not Turn off
    const sub = Notification.permission === 'granted' && onList().includes(props.code) ? await current() : null
    if (!sub) {
      state.value = 'off'
      return
    }
    state.value = 'on'
    try {
      await $fetch(`/api/bookings/${props.code}/push`, { method: 'POST', body: { token: props.token, subscription: sub.toJSON() } })
    }
    catch (e: unknown) {
      // No answer (offline): leave it as it was. The server refused it: it won't be sent, so show off
      if ((e as { response?: unknown })?.response) {
        remember(false)
        state.value = 'off'
      }
    }
  }
  catch {
    state.value = 'off'
  }
}

async function turnOn() {
  note.value = null
  state.value = 'busy'
  try {
    // Asked here, on the tap, never before (D37)
    const answer = await Notification.requestPermission()
    if (answer !== 'granted') {
      state.value = answer === 'denied' ? 'blocked' : 'off'
      return
    }
    const reg = await pushWorker()
    const sub = await reg.pushManager.getSubscription() ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) })
    await $fetch(`/api/bookings/${props.code}/push`, { method: 'POST', body: { token: props.token, subscription: sub.toJSON() } })
    remember(true)
    state.value = 'on'
    note.value = `Reminders are on. I'll send one ${ahead.value} before your trip, and before any balance is due.`
  }
  catch (e: unknown) {
    state.value = 'off'
    const err = e as { data?: { statusMessage?: string }, statusMessage?: string }
    note.value = err?.data?.statusMessage || err?.statusMessage || (navigator.onLine ? 'I couldn\'t turn reminders on just now. Try again in a moment.' : 'No signal. Try again when you\'re back online.')
  }
}

async function turnOff() {
  note.value = null
  state.value = 'busy'
  try {
    const sub = await current()
    // Only this booking: the same push address may carry another booking's reminders
    if (sub) await $fetch(`/api/bookings/${props.code}/push`, { method: 'DELETE', body: { token: props.token, endpoint: sub.endpoint } })
    remember(false)
    state.value = 'off'
    note.value = 'Reminders are off on this phone.'
  }
  catch {
    state.value = 'on'
    note.value = navigator.onLine ? 'I couldn\'t turn reminders off just now. Try again in a moment.' : 'No signal. Try again when you\'re back online.'
  }
}
</script>

<template>
  <div v-if="state !== 'hidden'" class="reminders">
    <p class="reminders-h">Reminders on this phone</p>
    <p v-if="state === 'iphone'" class="reminders-line">On iPhone, add the app to your Home Screen first (Share, then Add to Home Screen), open it from there, and turn reminders on here.</p>
    <p v-else-if="state === 'blocked'" class="reminders-line">Notifications are blocked for this site. To get reminders, allow them in your browser's settings for this site.</p>
    <template v-else>
      <p class="reminders-line">A nudge {{ ahead }} before your trip, and before any balance is due. You don't need it to book or pay.</p>
      <button v-if="state === 'on'" type="button" class="reminders-btn" :disabled="!known" @click="turnOff">Turn off reminders</button>
      <button v-else type="button" class="reminders-btn" :disabled="state === 'busy' || !known" @click="turnOn">{{ state === 'busy' ? 'One moment…' : 'Remind me on this phone' }}</button>
    </template>
    <!-- Always there, so screen readers announce each new note -->
    <p class="reminders-line" :class="{ 'mt-2': note }" role="status">{{ note }}</p>
  </div>
</template>

<style scoped>
.reminders { margin-top: 1rem; padding-top: 0.875rem; border-top: 1px solid var(--ds-line); }
.reminders-h { font-size: 0.875rem; font-weight: 800; color: var(--ds-ink); }
.reminders-line { margin-top: 0.25rem; font-size: 0.8125rem; color: var(--ds-ink-muted); }
.reminders-btn { display: inline-flex; align-items: center; min-height: 2.75rem; margin-top: 0.625rem; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: var(--ds-surface-raised); font-size: 0.875rem; font-weight: 700; color: var(--ds-ink); }
.reminders-btn:disabled { opacity: 0.6; }
</style>
