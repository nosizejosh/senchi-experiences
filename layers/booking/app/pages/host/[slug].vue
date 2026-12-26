<script setup lang="ts">
/**
 * The host app, /host/<organisation> (#66, D311; canvas "Host app", A chosen
 * 24 Dec): today by the clock, on the phone of whoever looks after the
 * guests, with or without signal. The page itself holds nothing about
 * anyone, so its own worker (public/host/sw.js) can keep it; Today comes
 * from the server after the page loads and is kept in IndexedDB. A tap is
 * kept first, shown at once and sent now or when the signal returns; the
 * server counts it once. Saying no to an order, and money, need signal.
 * No Nuxt UI, no auth client: the API refuses anyone who isn't the host's.
 */
import type { CantReason, HostDay, HostItem, HostRow, StayTapKind } from '../../../shared/utils/inStay'
import type { StoredTap } from '../../utils/hostStore'

definePageMeta({ layout: 'host', auth: false })
const slug = String(useRoute().params.slug ?? '').toLowerCase()
if (!/^[a-z0-9-]{1,60}$/.test(slug)) throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })
const pushKey = String(useRuntimeConfig().public.pushKey || '')
const TAP_SYNC = 'senchi-host-taps'
const API = `/api/host/${slug}/in-stay`

const day = shallowRef<(HostDay & { host?: string }) | null>(null)
const taps = shallowRef<StoredTap[]>([])
const missed = shallowRef<StoredTap[]>([])
const fresh = shallowRef<HostItem[]>([])
/** loading | ok | offline | signed-out | not-yours */
const state = ref<'loading' | 'ok' | 'offline' | 'signed-out' | 'not-yours'>('loading')
const sending = ref(false)
const said = ref('')
/** The phone's own date (Ghana is on GMT), looked at each minute: midnight passes with no signal too */
const phoneDay = ref('')
const shown = computed(() => day.value ? withTaps(onDay(day.value, phoneDay.value), taps.value.map(t => t.tap)) : null)
const today = computed(() => shown.value?.today ?? '')
const rows = computed(() => shown.value ? hostRows(shown.value) : null)
const waitingFor = (r: HostRow) => taps.value.filter(t => (r.item && t.tap.item === r.item.id) || (t.tap.line && r.key.endsWith(t.tap.line))).at(-1)?.tap ?? null
const money = (p: number) => formatCedis(p) ?? ''
const clock = (iso: string) => iso.slice(11, 16)
const dayLine = computed(() => today.value ? formatDate(new Date(`${today.value}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'UTC' }) : '')
const plus = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const dayWord = (d: string) => d === today.value ? 'Today' : today.value && d === plus(today.value, 1) ? 'Tomorrow' : formatDate(new Date(`${d}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const TAP_WORDS: Record<StayTapKind, string> = { seen: 'Seen', on_way: 'On its way', done: 'Done', arrived: 'They\'re in', left: 'They\'ve left' }

type Failed = { statusCode?: number, data?: { statusMessage?: string } }
async function reread() {
  taps.value = await hostStore.taps(slug)
  missed.value = await hostStore.missed(slug)
}

/** Sends what's waiting; the worker does the same with the app closed, and the server counts each once */
async function flush(user: string) {
  const mine = (await hostStore.taps(slug)).filter(t => t.user === user).slice(0, 100)
  if (!mine.length) return
  sending.value = true
  try {
    const { results } = await $fetch<{ results: Array<{ id: string, result: string }> }>(`${API}/taps`, { method: 'POST', body: { user, taps: mine.map(t => t.tap) } })
    await hostStore.settle(results.map(r => r.id), mine.filter(t => results.some(r => r.id === t.id && r.result === 'too_late')))
  }
  finally {
    sending.value = false
    await reread()
  }
}

let busy = false
let again = false
async function refresh(): Promise<void> {
  // A tap made while Today is being read goes in the next read, not the next minute
  if (busy) { again = true; return }
  busy = true
  again = false
  const was = day.value
  const wasOffline = state.value === 'offline'
  try {
    // 409: someone else is signed in now. Reading Today says who, and what isn't theirs is cleared below
    if (was && taps.value.length) await flush(was.user).catch((e) => { if ((e as Failed).statusCode !== 409) throw e })
    const now = await $fetch<HostDay & { host: string }>(`${API}/day`)
    // Someone else signed in on this phone: nothing of the last person's stays or is sent as theirs
    const notMine = (await hostStore.taps(slug)).filter(t => t.user !== now.user).map(t => t.id)
    if (notMine.length) await hostStore.settle(notMine, [])
    if (was && was.user !== now.user) await hostStore.clearMissed()
    else if (was && wasOffline) fresh.value = [...fresh.value, ...now.items.filter(i => i.status === 'new' && !was.items.some(x => x.id === i.id) && !fresh.value.some(x => x.id === i.id))]
    day.value = now
    await hostStore.keepDay(slug, now)
    await reread()
    state.value = 'ok'
  }
  catch (e) {
    const status = (e as Failed).statusCode
    if (status === 401) state.value = 'signed-out'
    else if (status === 403 || status === 404) {
      state.value = 'not-yours'
      day.value = null
      await hostStore.dropDay(slug)
    }
    else state.value = 'offline'
  }
  busy = false
  if (again && state.value === 'ok') await refresh()
}

/* ---- taps ---- */
async function tap(t: { kind: StayTapKind, item?: string, line?: string }) {
  if (!day.value) return
  const id = crypto.randomUUID()
  await hostStore.addTap({ id, slug, user: day.value.user, tap: { id, at: new Date().toISOString(), kind: t.kind, ...(t.item ? { item: t.item, moved: day.value.items.find(i => i.id === t.item)?.movedAt ?? null } : { line: t.line }) } })
  await reread()
  said.value = `${TAP_WORDS[t.kind]}.`
  // Sent by the browser when the signal returns, even with the app closed, where it can
  const reg = await navigator.serviceWorker?.getRegistration('/host/').catch(() => undefined) as (ServiceWorkerRegistration & { sync?: { register: (tag: string) => Promise<void> } }) | undefined
  await reg?.sync?.register(TAP_SYNC).catch(() => {})
  await refresh()
}

/* ---- can't do it (signal only) ---- */
const REASONS: Array<{ key: CantReason, label: string }> = [{ key: 'cook', label: 'The cook isn\'t free' }, { key: 'time', label: 'There isn\'t time' }, { key: 'stock', label: 'Something has run out' }, { key: 'other', label: 'Another reason' }]
const refusing = ref<HostItem | null>(null)
const reason = ref<CantReason | ''>('')
const problem = ref<string | null>(null)
const dialog = ref<HTMLDialogElement | null>(null)
const acting = ref(false)
async function ask(i: HostItem) {
  refusing.value = i
  reason.value = ''
  problem.value = null
  await nextTick()
  dialog.value?.showModal()
}
async function refuse() {
  if (!refusing.value || !reason.value) { problem.value = 'Say why first.'; return }
  acting.value = true
  try {
    const r = await $fetch<{ refund: string, amountPesewas: number }>(`${API}/items/${refusing.value.id}/cant`, { method: 'POST', body: { reason: reason.value, confirm: true } })
    said.value = r.refund === 'none' ? `The guest knows. ${money(r.amountPesewas)} is off the company's bill.` : r.refund === 'unclear' ? `The guest knows. Paystack didn't answer clearly about ${money(r.amountPesewas)}, so 82Brands is checking it. Don't send it again.` : r.refund === 'sent' ? `${money(r.amountPesewas)} is on its way back to the guest.` : `The guest knows. An owner or admin sends ${money(r.amountPesewas)} back.`
    dialog.value?.close()
    await refresh()
  }
  catch (e) { problem.value = (e as Failed).statusCode ? (e as Failed).data?.statusMessage ?? 'That didn\'t work.' : 'No signal, so nothing changed. Try again when it\'s back.' }
  acting.value = false
}
const sendProblem = ref<string | null>(null)
async function sendBack(i: HostItem) {
  if (!window.confirm(`Send ${money(i.paid)} back to ${i.who} for ${i.label}?`)) return
  sendProblem.value = null
  acting.value = true
  try {
    await $fetch(`${API}/items/${i.id}/refund`, { method: 'POST', body: { confirm: true } })
    said.value = `${money(i.paid)} is on its way back.`
  }
  catch (e) { sendProblem.value = (e as Failed).statusCode ? ((e as { data?: { message?: string } }).data?.message ?? (e as Failed).data?.statusMessage ?? 'That didn\'t work.') : 'No signal, so nothing was sent. Try again when it\'s back.' }
  acting.value = false
  await refresh()
}

/* ---- this phone: its worker, notifications, the home screen ---- */
const push = ref<'hidden' | 'off' | 'on' | 'blocked' | 'busy'>('hidden')
const pushNote = ref('')
const pwa = useNuxtApp().$pwa as { showInstallPrompt?: boolean, install?: () => Promise<unknown> } | undefined
const install = ref<'hidden' | 'prompt' | 'iphone'>('hidden')
async function setUpPhone() {
  if (!('serviceWorker' in navigator)) return
  try {
    await navigator.serviceWorker.register('/host/sw.js', { scope: '/host/' })
    const reg = await navigator.serviceWorker.ready
    const keep = () => reg.active?.postMessage({ type: 'keep', page: location.href, files: [...new Set([...performance.getEntriesByType('resource').map(r => r.name), ...[...document.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet],link[rel=modulepreload],link[rel=preload]')].map(l => l.href), ...[...document.querySelectorAll<HTMLScriptElement>('script[src]')].map(s => s.src)])] })
    // Each time Today is up to date, not only when the page opened with signal
    watch(state, (s) => { if (s === 'ok') setTimeout(keep, 1500) }, { immediate: true })
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data?.type === 'sent') reread().then(refresh)
      if (e.data?.type === 'order') refresh()
    })
    if (pushKey && 'PushManager' in window && 'Notification' in window) push.value = Notification.permission === 'denied' ? 'blocked' : 'off'
    // "On" only when the server has this phone for this host and this person: sent again each time it opens
    const sub = push.value === 'off' && Notification.permission === 'granted' ? await reg.pushManager.getSubscription() : null
    if (sub) push.value = await $fetch(`${API}/push`, { method: 'POST', body: sub.toJSON() }).then(() => 'on' as const, () => 'off' as const)
  }
  catch { /* a browser that keeps nothing still shows Today while there is signal */ }
}
const keyBytes = (k: string) => Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - k.length % 4) % 4)), c => c.charCodeAt(0))
async function notify(on: boolean) {
  pushNote.value = ''
  push.value = 'busy'
  try {
    const reg = await navigator.serviceWorker.ready
    if (on) {
      const answer = await Notification.requestPermission()
      if (answer !== 'granted') { push.value = answer === 'denied' ? 'blocked' : 'off'; return }
      const sub = await reg.pushManager.getSubscription() ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(pushKey) })
      await $fetch(`${API}/push`, { method: 'POST', body: sub.toJSON() })
      push.value = 'on'
      return
    }
    const sub = await reg.pushManager.getSubscription()
    if (sub) {
      await $fetch(`${API}/push`, { method: 'DELETE', body: { endpoint: sub.endpoint } })
      await sub.unsubscribe()
    }
    push.value = 'off'
  }
  catch (e) {
    push.value = on ? 'off' : 'on'
    pushNote.value = (e as Failed).data?.statusMessage ?? 'That didn\'t work. Try again with signal.'
  }
}
async function signOut() {
  const n = taps.value.length
  if (!window.confirm(n ? `${n} ${n === 1 ? 'tap hasn\'t' : 'taps haven\'t'} been sent and will be lost. Sign out anyway?` : 'Sign out? Today is cleared from this phone.')) return
  if (push.value === 'on') await notify(false)
  await clearHostPhone()
  window.location.assign('/logout')
}

let timer: ReturnType<typeof setInterval> | undefined
const wake = () => { phoneDay.value = new Date().toISOString().slice(0, 10); if (document.visibilityState === 'visible') refresh() }
onMounted(async () => {
  phoneDay.value = new Date().toISOString().slice(0, 10)
  const kept = await hostStore.day(slug).catch(() => null)
  // Kept for the host's own number of days, then cleared (System → Bookings, Settings → Booking rules)
  if (kept && Date.now() - Date.parse(kept.at) > kept.keepDays * 86_400_000) await hostStore.dropDay(slug)
  else if (kept) day.value = kept
  await reread().catch(() => {})
  await refresh()
  await setUpPhone()
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true
  if (!standalone) install.value = /iPhone|iPad|iPod/.test(navigator.userAgent) ? 'iphone' : pwa?.showInstallPrompt ? 'prompt' : 'hidden'
  timer = setInterval(wake, 60_000)
  document.addEventListener('visibilitychange', wake)
  window.addEventListener('online', wake)
})
watch(() => pwa?.showInstallPrompt, (v) => { if (v && install.value === 'hidden') install.value = 'prompt' })
onBeforeUnmount(() => {
  clearInterval(timer)
  document.removeEventListener('visibilitychange', wake)
  window.removeEventListener('online', wake)
})
const changed = computed(() => [
  ...fresh.value.map(i => ({ key: i.id, unit: i.unit, title: `New: ${i.label}, ${dayWord(i.date).toLowerCase()} ${i.time}`.trim(), sub: i.movedAt ? `Moved ${clock(i.movedAt)}` : `${i.onCredit ? 'Ordered' : 'Paid'} ${clock(i.paidAt)}` })),
  ...missed.value.map((t) => {
    const i = day.value?.items.find(x => x.id === t.tap.item)
    return { key: t.id, unit: i?.unit ?? '', title: i ? `${i.label} had changed` : 'Something had changed', sub: `Your "${TAP_WORDS[t.tap.kind]}" from ${clock(t.tap.at)} came too late, so the guest wasn't shown it.` }
  })
])
async function gotIt() {
  fresh.value = []
  await hostStore.clearMissed()
  await reread()
}
const signIn = `/signin?redirect=${encodeURIComponent(`/host/${slug}`)}`
const sections = computed(() => rows.value ? [{ key: 'new', title: `New · ${rows.value.fresh.length}`, list: rows.value.fresh }, { key: 'next', title: 'Next', list: rows.value.next }, { key: 'tomorrow', title: 'Tomorrow', list: rows.value.tomorrow }, { key: 'later', title: 'Later', list: rows.value.later }, { key: 'done', title: `Done today · ${rows.value.done.length}`, list: rows.value.done }].filter(s => s.list.length) : [])

useSeoMeta({ title: 'Today for hosts', robots: 'noindex, nofollow' })
useHead({ titleTemplate: null, link: [{ rel: 'manifest', href: `/host/${slug}/manifest.webmanifest`, tagPriority: 'critical' }], meta: [{ name: 'theme-color', content: '#ad3d14' }] })
</script>

<template>
  <div class="host">
    <header class="top">
      <h1>Today <span>{{ dayLine }}</span></h1>
      <span v-if="state === 'ok' && day" class="state is-ok">Up to date · {{ clock(day.at) }}</span>
    </header>
    <p v-if="state === 'offline'" class="net" role="status">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M2 8.8a15 15 0 0 1 4.2-2.5M10.7 5.1A15 15 0 0 1 22 8.8M5 12.9a10 10 0 0 1 5.2-2.7M16.8 11.1a10 10 0 0 1 2.2 1.8M8.5 16.4a5 5 0 0 1 7 0M12 20h.01M3 3l18 18" /></svg>
      <span><b>No signal.</b> {{ day ? `This is Today as it was at ${clock(day.at)}${day.today === today ? '' : ` on ${formatDate(new Date(`${day.today}T00:00:00Z`), { weekday: 'long', timeZone: 'UTC' })}`}.` : 'Today opens once this phone has had signal.' }}</span>
    </p>
    <p v-if="taps.length" class="net is-wait" role="status">{{ sending ? `Sending ${taps.length} ${taps.length === 1 ? 'tap' : 'taps'}` : `${taps.length} ${taps.length === 1 ? 'tap' : 'taps'} waiting to send` }}</p>

    <main class="body">
      <p class="sr-only" role="status">{{ said }}</p>
      <section v-if="state === 'signed-out'" class="card">
        <h2>Sign in to see Today</h2>
        <p class="sub">{{ taps.length ? 'Your taps are still on this phone, and are sent once you sign in.' : 'For the people who look after this host\'s guests.' }}</p>
        <a :href="signIn" class="big">Sign in</a>
      </section>
      <section v-else-if="state === 'not-yours'" class="card">
        <h2>This isn't a host you work for</h2>
        <p class="sub">Ask its owner to add you under Settings, Members.</p>
        <a href="/admin" class="small">Open the back office</a>
      </section>
      <p v-else-if="!day && state === 'loading'" class="sub">Opening Today…</p>

      <template v-if="day && state !== 'signed-out'">
        <section v-if="changed.length" class="card">
          <h2>While you had no signal</h2>
          <ul><li v-for="c in changed" :key="c.key" class="line"><span v-if="c.unit" class="flat">{{ c.unit }}</span><span><b>{{ c.title }}</b><span class="sub block">{{ c.sub }}</span></span></li></ul>
          <button type="button" class="small wide" @click="gotIt">OK</button>
        </section>

        <section v-if="rows!.owed.length && day.canRefund" class="card is-now" aria-label="Money to send back">
          <h2>Money to send back</h2>
          <div v-for="i in rows!.owed" :key="i.id" class="mt">
            <p>{{ i.unit }}, {{ i.who }}: {{ i.label }} {{ i.byGuest ? 'was cancelled in time' : i.stayMoved ? 'came off when the stay moved' : 'couldn\'t be done' }}.</p>
            <button type="button" class="big" :disabled="acting || state === 'offline'" @click="sendBack(i)">{{ state === 'offline' ? 'Needs signal' : `Send ${money(i.paid)} back` }}</button>
          </div>
          <p v-if="sendProblem" class="problem" role="alert">{{ sendProblem }}</p>
        </section>

        <p v-if="!sections.length" class="card">Nothing for today or tomorrow. New orders show here at once.</p>
        <section v-for="s in sections" :key="s.key" :aria-labelledby="`h-${s.key}`">
          <h2 :id="`h-${s.key}`" class="cap">{{ s.title }}</h2>
          <ul class="list">
            <li v-for="r in s.list" :key="r.key" class="card" :class="{ 'is-now': s.key === 'new', 'is-done': s.key === 'done' }">
              <p class="line">
                <span class="time">{{ s.key === 'new' ? dayWord(r.item!.date) : '' }} {{ r.time || (s.key === 'done' ? '' : 'Any time') }}</span>
                <span v-if="r.unit" class="flat">{{ r.unit }}</span>
                <b class="grow">{{ r.title }}</b>
              </p>
              <p v-if="r.sub" class="note">{{ r.sub }}</p>
              <p v-if="r.item && s.key === 'new'" class="sub">{{ r.item.onCredit ? 'On the company\'s bill' : 'Paid' }} {{ money(r.item.paid) }} at {{ clock(r.item.paidAt) }}{{ r.item.movedAt ? `. Moved here at ${clock(r.item.movedAt)}` : '' }}</p>
              <p v-if="waitingFor(r)" class="waiting">{{ TAP_WORDS[waitingFor(r)!.kind] }} {{ clock(waitingFor(r)!.at) }}, waiting to send</p>
              <p v-else-if="r.item?.statusAt && s.key !== 'done'" class="sub">{{ TAP_WORDS[r.item.status as 'seen'] }} {{ clock(r.item.statusAt) }}</p>
              <button v-if="r.tap && s.key !== 'tomorrow'" type="button" :class="s.key === 'new' ? 'big' : 'small wide'" :aria-label="`${r.tap.label}: ${r.unit ?? ''} ${r.title}`" @click="tap(r.tap)">{{ r.tap.label }}</button>
              <button v-if="r.item && ['new', 'seen', 'on_way'].includes(r.item.status)" type="button" class="quiet" :disabled="state === 'offline'" :aria-label="`I can't do this${state === 'offline' ? ': needs signal' : ''}, ${r.title}`" @click="ask(r.item)">{{ state === 'offline' ? 'I can\'t do this: needs signal' : 'I can\'t do this' }}</button>
            </li>
          </ul>
        </section>

        <section v-if="rows!.off.length" class="card" aria-label="Cancelled by guests">
          <h2>Cancelled by guests</h2>
          <ul><li v-for="i in rows!.off" :key="i.id" class="line"><span class="flat">{{ i.unit }}</span><span><b>{{ i.label }}</b><span class="sub block">{{ dayWord(i.date) }}{{ i.time ? ` ${i.time}` : '' }}. Please don't make it.</span></span></li></ul>
        </section>

        <section v-if="push !== 'hidden' || install !== 'hidden'" class="card">
          <h2>This phone</h2>
          <template v-if="push !== 'hidden'">
            <p v-if="push === 'blocked'" class="sub">Notifications are blocked for this site. Allow them in the browser's settings to hear of new orders.</p>
            <template v-else>
              <p class="sub">{{ push === 'on' ? 'You hear of each new order, even with the app closed.' : 'Hear of each new order, even with the app closed.' }}</p>
              <button type="button" class="small wide" :disabled="push === 'busy'" @click="notify(push !== 'on')">{{ push === 'on' ? 'Turn off' : push === 'busy' ? 'One moment…' : 'Tell me about new orders' }}</button>
            </template>
            <p v-if="pushNote" class="problem" role="alert">{{ pushNote }}</p>
          </template>
          <p v-if="install === 'iphone'" class="sub mt">To keep Today on your home screen: Share, then Add to Home Screen.</p>
          <button v-else-if="install === 'prompt'" type="button" class="small wide mt" @click="pwa?.install?.()">Add to home screen</button>
        </section>
        <p class="foot"><a :href="`/admin/${slug}`">Quotes, partners and money</a> open in the back office and need signal.</p>
        <p class="foot">This phone keeps today, tomorrow and orders still to do: flats, first names, orders and their times. Signing out clears it. <button type="button" @click="signOut">Sign out</button></p>
      </template>
    </main>

    <dialog ref="dialog" class="dialog" aria-labelledby="refuse-h" @close="refusing = null">
      <form v-if="refusing" @submit.prevent="refuse">
        <h2 id="refuse-h">You can't do {{ refusing.label }}?</h2>
        <p class="sub">{{ refusing.who }} in {{ refusing.unit }} is told{{ refusing.onCredit ? `, and ${money(refusing.paid)} comes off the company's bill` : `, and gets ${money(refusing.paid)} back` }}. This can't be undone.</p>
        <fieldset><legend class="sr-only">Why</legend>
          <label v-for="r in REASONS" :key="r.key" class="radio"><input v-model="reason" type="radio" name="reason" :value="r.key">{{ r.label }}</label>
        </fieldset>
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
        <button type="submit" class="big" :disabled="acting">{{ acting ? 'One moment…' : 'Tell the guest' }}</button>
        <button type="button" class="small wide" @click="dialog?.close()">Go back</button>
      </form>
    </dialog>
  </div>
</template>

<style scoped>
.host { max-width: 34rem; margin: 0 auto; font-family: var(--ds-font-sans, system-ui, sans-serif); }
.top { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; min-height: 3.75rem; padding: 0.5rem 1rem; border-bottom: 1px solid var(--ds-line); background: var(--ds-surface-raised); }
.top h1 { font-size: 1.125rem; font-weight: 800; }
.top h1 span { margin-left: 0.375rem; font-size: 0.875rem; font-weight: 500; color: var(--ds-ink-muted); }
.state { padding: 0.1875rem 0.625rem; border-radius: 999px; font-size: 0.75rem; font-weight: 700; white-space: nowrap; }
.state.is-ok { background: var(--ds-calm); color: var(--ds-success); }
.net { display: flex; align-items: center; gap: 0.625rem; padding: 0.75rem 1rem; background: var(--ds-ink); font-size: 0.875rem; color: #fff; }
.net svg { flex: none; }
.net.is-wait { background: var(--ds-surface-tint); font-weight: 700; color: var(--ds-warning); }
.body { display: flex; flex-direction: column; gap: 0.875rem; padding: 1rem 1rem 2.5rem; }
h2 { font-size: 1.0625rem; font-weight: 800; }
.cap { margin: 0.375rem 0 0.5rem; font-size: 0.875rem; }
.list { display: flex; flex-direction: column; gap: 0.625rem; }
.card { padding: 0.875rem 1rem; border: 1px solid var(--ds-line); border-radius: 0.875rem; background: var(--ds-surface-raised); }
.card.is-now { border: 2px solid var(--ds-primary); }
.card.is-done b { font-weight: 600; color: var(--ds-success); }
.line { display: flex; align-items: center; gap: 0.625rem; padding: 0.125rem 0; }
.grow { flex: 1; min-width: 0; font-size: 1.0625rem; line-height: 1.3; }
.time { flex: none; min-width: 2.75rem; font-size: 0.8125rem; font-weight: 700; color: var(--ds-ink-muted); }
.flat { flex: none; display: inline-grid; place-items: center; min-width: 2.75rem; min-height: 2rem; padding: 0 0.5rem; border-radius: 0.5rem; background: var(--ds-ink); font-size: 0.9375rem; font-weight: 800; color: #fff; }
.sub { margin-top: 0.25rem; font-size: 0.875rem; line-height: 1.4; color: var(--ds-ink-muted); }
.note { margin-top: 0.25rem; font-size: 0.9375rem; }
.waiting { margin-top: 0.375rem; font-size: 0.875rem; font-weight: 700; color: var(--ds-warning); }
.big, .small { display: flex; align-items: center; justify-content: center; border-radius: 0.75rem; text-decoration: none; }
.big { width: 100%; min-height: 3.5rem; margin-top: 0.75rem; background: var(--ds-primary); font-size: 1.0625rem; font-weight: 800; color: #fff; }
.small { display: inline-flex; min-height: 3rem; margin-top: 0.625rem; padding: 0 0.875rem; border: 1px solid var(--ds-line-strong); background: var(--ds-surface-raised); font-size: 0.9375rem; font-weight: 700; color: var(--ds-ink); }
.wide { display: flex; width: 100%; }
.quiet { display: block; width: 100%; min-height: 2.75rem; margin-top: 0.25rem; font-size: 0.875rem; font-weight: 600; text-decoration: underline; color: var(--ds-ink-muted); }
.quiet:disabled { text-decoration: none; }
.big:disabled { opacity: 0.6; }
.problem { margin-top: 0.625rem; font-size: 0.875rem; font-weight: 600; color: var(--ds-danger); }
.foot { font-size: 0.8125rem; line-height: 1.5; color: var(--ds-ink-muted); }
.foot a, .foot button { font-weight: 700; text-decoration: underline; color: var(--ds-ink); }
.mt { margin-top: 0.75rem; }
.dialog { width: min(30rem, calc(100vw - 2rem)); margin: auto; padding: 1.25rem; border: 0; border-radius: 1rem; background: var(--ds-surface-raised); color: var(--ds-ink); }
.dialog::backdrop { background: rgb(0 0 0 / 45%); }
.radio { display: flex; align-items: center; gap: 0.625rem; min-height: 3rem; font-size: 1rem; font-weight: 600; }
.radio input { width: 1.25rem; height: 1.25rem; accent-color: var(--ds-primary); }
fieldset { margin-top: 0.5rem; }
</style>
