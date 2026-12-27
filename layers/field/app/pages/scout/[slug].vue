<script setup lang="ts">
/**
 * Scout mode, /scout/<organisation> (#1103, D443): a scout's prospects and
 * adding one, on their own phone, with or without signal, the way the host
 * app does (D311). The page itself holds nothing about anyone, so its own
 * worker (public/scout/sw.js) can keep it; what the server gave is in
 * IndexedDB. What is done is kept on the phone first, shown at once and sent
 * now or when the signal returns. What the server can't take is shown until
 * the scout settles it, never dropped. No Nuxt UI, no auth client.
 */
import { PROSPECT_CATEGORIES, PROSPECT_STATUSES, type ProspectFields, type ProspectStatus, type ProspectView } from '../../../shared/utils/scouts'
import type { AddInput, Queued, ScoutHome, Stuck } from '../../utils/scoutStore'

definePageMeta({ layout: 'host', auth: false })
const slug = String(useRoute().params.slug ?? '').toLowerCase()
if (!/^[a-z0-9-]{1,60}$/.test(slug)) throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })
const API = `/api/scout/${slug}`

const home = shallowRef<ScoutHome | null>(null)
const queue = shallowRef<Queued[]>([])
const stuck = shallowRef<Stuck[]>([])
const state = ref<'loading' | 'ok' | 'offline' | 'signed-out' | 'not-yours'>('loading')
const said = ref('')
const today = ref('')
type Failed = { statusCode?: number, data?: { statusMessage?: string, data?: { reason?: string, prospect?: string } } }

async function reread() {
  queue.value = await scoutStore.queue(slug)
  stuck.value = await scoutStore.stuck(slug)
}

/** Sends what's waiting, in the order it was done. A refusal is kept for the scout; no answer leaves it waiting */
async function flush(user: string) {
  for (const e of (await scoutStore.queue(slug)).filter(q => q.user === user)) {
    try {
      await $fetch(`${API}/prospects`, { method: 'POST', body: e.add })
      await scoutStore.sent(e.id)
    }
    catch (err) {
      const f = err as Failed
      if (!f.statusCode || f.statusCode >= 500 || f.statusCode === 401 || f.statusCode === 403) throw err
      await scoutStore.refused({ id: e.id, slug, user, entry: e, said: f.data?.statusMessage ?? 'We couldn\'t take this one.', reason: f.data?.data?.reason ?? '', theirs: f.data?.data?.prospect })
    }
  }
}

let busy = false
let again = false
async function refresh(): Promise<void> {
  if (busy) { again = true; return }
  busy = true
  again = false
  try {
    if (home.value && queue.value.length) await flush(home.value.user)
    const now = await $fetch<ScoutHome>(`${API}/home`)
    home.value = now
    await scoutStore.keepHome(slug, now)
    state.value = 'ok'
  }
  catch (e) {
    const status = (e as Failed).statusCode
    if (status === 401) state.value = 'signed-out'
    else if (status === 403) {
      state.value = 'not-yours'
      home.value = null
      await scoutStore.dropHome(slug)
    }
    else state.value = 'offline'
  }
  await reread().catch(() => {})
  busy = false
  if (again && state.value === 'ok') await refresh()
}

/* ---- the list: what the server has, and what is still on this phone ---- */
type Row = ProspectView & { waiting?: boolean }
const asRow = (e: Queued): Row => ({ ...e.add, category: e.add.category as ProspectView['category'], contactName: e.add.contactName ?? null, contactPhone: e.add.contactPhone ?? null, note: e.add.note ?? null, areaId: '', area: '', status: 'found', version: 0, updatedAt: e.at, visits: [], waiting: true })
const rows = computed<Row[]>(() => {
  const known = new Set(home.value?.prospects.map(p => p.id))
  return [...queue.value.filter(e => !known.has(e.add.id)).map(asRow).reverse(), ...(home.value?.prospects ?? [])]
})
const ORDER: ProspectStatus[] = ['agreed', 'talking', 'found', 'declined']
const sections = computed(() => ORDER.map(s => ({ key: s, title: PROSPECT_STATUSES[s], list: rows.value.filter(r => r.status === s) })).filter(s => s.list.length))
const openAreas = computed(() => home.value?.areas.filter(a => a.open) ?? [])
const daysAgo = (iso: string) => Math.max(0, Math.round((Date.parse(today.value) - Date.parse(iso.slice(0, 10))) / 86_400_000))
const ago = (iso: string) => { const n = daysAgo(iso); return n === 0 ? 'today' : n === 1 ? 'yesterday' : n < 14 ? `${n} days ago` : formatDate(new Date(iso), { day: 'numeric', month: 'short', timeZone: 'UTC' }) }
const under = (r: Row) => [PROSPECT_CATEGORIES[r.category], r.waiting ? 'waiting to send' : r.visits[0] ? `visited ${ago(r.visits[0].visitedAt)}` : `found ${ago(r.foundAt)}`].join(' · ')
const clock = (iso: string) => iso.slice(11, 16)

/* ---- adding, or putting right one the server couldn't take ---- */
const adding = ref(false)
const from = shallowRef<Stuck | null>(null)
const fromPhoto = shallowRef<Blob | null>(null)
const saving = ref(false)
async function openAdd(s: Stuck | null = null) {
  from.value = s
  fromPhoto.value = s ? (await scoutStore.photo(s.entry.add.id))?.blob ?? null : null
  said.value = ''
  adding.value = true
  // The phone's own Back closes the form, not the app
  history.pushState({ ...history.state, scoutAdd: true }, '')
  await nextTick()
  window.scrollTo(0, 0)
}
const closeAdd = () => { if (adding.value) history.back() }
const popped = () => { adding.value = false; from.value = null }
async function save(f: ProspectFields, photo: Blob | null) {
  if (!home.value) return
  saving.value = true
  const now = new Date().toISOString()
  const add: AddInput = { ...f, id: from.value?.entry.add.id ?? crypto.randomUUID(), foundAt: from.value?.entry.add.foundAt ?? now }
  await scoutStore.add({ id: from.value?.id ?? crypto.randomUUID(), slug, user: home.value.user, at: now, kind: 'add', add }, photo ? [{ id: add.id, prospect: add.id, blob: photo }] : [])
  await reread()
  saving.value = false
  closeAdd()
  said.value = `${f.name} is saved.`
  await refresh()
}
async function takeOff(s: Stuck) {
  if (!window.confirm(`Take ${s.entry.add.name} off this phone? It was never sent.`)) return
  await scoutStore.takeOff(s.id)
  await reread()
}

let timer: ReturnType<typeof setInterval> | undefined
const wake = () => { today.value = new Date().toISOString().slice(0, 10); if (document.visibilityState === 'visible') refresh() }
onMounted(async () => {
  today.value = new Date().toISOString().slice(0, 10)
  home.value = await scoutStore.home(slug).catch(() => null)
  await reread().catch(() => {})
  await refresh()
  timer = setInterval(wake, 60_000)
  document.addEventListener('visibilitychange', wake)
  window.addEventListener('online', wake)
  window.addEventListener('popstate', popped)
})
onBeforeUnmount(() => {
  clearInterval(timer)
  document.removeEventListener('visibilitychange', wake)
  window.removeEventListener('online', wake)
  window.removeEventListener('popstate', popped)
})
useSeoMeta({ title: 'Scout', robots: 'noindex, nofollow' })
useHead({ titleTemplate: null, meta: [{ name: 'theme-color', content: '#ad3d14' }] })
</script>

<template>
  <div class="scout">
    <ScoutAdd v-if="adding && home" :home="home" :from="from?.entry.add" :photo="fromPhoto" :saving="saving" @save="save" @close="closeAdd" />

    <template v-else>
      <header class="top">
        <div>
          <h1>Your prospects</h1>
          <p v-if="home" class="sub">{{ openAreas.length ? openAreas.map(a => a.name).join(', ') : 'No open area yet' }}</p>
        </div>
        <span v-if="state === 'ok' && home" class="state">Up to date · {{ clock(home.at) }}</span>
      </header>
      <p v-if="state === 'offline'" class="net" role="status"><ScoutIcon name="nosignal" /><span><b>No signal.</b> {{ home ? 'Carry on: everything is kept on this phone and sent when it\'s back.' : 'This opens once your phone has had signal.' }}</span></p>
      <p v-if="queue.length && state !== 'loading'" class="net is-wait" role="status">{{ queue.length }} waiting to send</p>

      <main class="body">
        <p class="sr-only" role="status">{{ said }}</p>
        <section v-if="state === 'signed-out'" class="card"><h2>Sign in to scout</h2><p class="sub">{{ queue.length ? 'What you added is still on this phone, and is sent once you sign in.' : 'For the people who find our partners.' }}</p><a :href="`/signin?redirect=${encodeURIComponent(`/scout/${slug}`)}`" class="big mt">Sign in</a></section>
        <section v-else-if="state === 'not-yours'" class="card"><h2>This is for scouts</h2><p class="sub">Ask whoever invited you to add you as a scout.</p></section>
        <p v-else-if="!home && state === 'loading'" class="sub">Opening your prospects…</p>

        <template v-if="home && state !== 'signed-out'">
          <section v-for="s in stuck" :key="s.id" class="card is-stuck">
            <h2>{{ s.entry.add.name }} wasn't added</h2>
            <p>{{ s.said }}</p>
            <div class="two"><button type="button" class="small" @click="openAdd(s)">Change it</button><button type="button" class="small" @click="takeOff(s)">Take it off</button></div>
          </section>

          <section v-if="!openAreas.length" class="card"><h2>You aren't on an open area yet</h2><p class="sub">Whoever invited you puts you on one. Then you can start adding.</p></section>
          <section v-else-if="!rows.length && !stuck.length" class="card"><h2>Who have you spotted?</h2><p class="sub">A weaver, a cook, a boat, a farm: stand at the gate and tap Add a prospect. It takes under a minute, and you don't need signal.</p></section>

          <section v-for="s in sections" :key="s.key" :aria-labelledby="`h-${s.key}`">
            <h2 :id="`h-${s.key}`" class="cap">{{ s.title }} <span>{{ s.list.length }}</span></h2>
            <ul class="list">
              <li v-for="r in s.list" :key="r.id" class="row">
                <span class="tile"><ScoutIcon :name="r.category" /></span>
                <span class="grow"><b>{{ r.name }}</b><span class="sub" :class="{ waiting: r.waiting }">{{ under(r) }}</span></span>
              </li>
            </ul>
          </section>
        </template>
      </main>

      <div v-if="home && openAreas.length && state !== 'signed-out'" class="dock"><button type="button" class="big" @click="openAdd()"><ScoutIcon name="plus" />Add a prospect</button></div>
    </template>
  </div>
</template>

<style scoped>
.scout { max-width: 34rem; min-height: 100dvh; margin: 0 auto; font-family: var(--ds-font-sans, system-ui, sans-serif); }
.top { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; min-height: 4rem; padding: 0.625rem 1rem; border-bottom: 1px solid var(--ds-line); background: var(--ds-surface-raised); }
.top h1 { font-size: 1.25rem; font-weight: 800; }
.state { flex: none; padding: 0.1875rem 0.625rem; border-radius: 999px; background: var(--ds-calm); font-size: 0.8125rem; font-weight: 700; white-space: nowrap; color: var(--ds-success); }
.net { display: flex; align-items: center; gap: 0.625rem; padding: 0.75rem 1rem; background: var(--ds-ink); font-size: 0.9375rem; line-height: 1.35; color: var(--ds-surface-raised); }
.net svg { flex: none; font-size: 1.25rem; }
.net.is-wait { background: var(--ds-surface-tint); font-weight: 700; color: var(--ds-warning); }
.body { display: flex; flex-direction: column; gap: 1.25rem; padding: 1rem 1rem 7rem; }
h2 { font-size: 1.0625rem; font-weight: 800; }
.cap { margin-bottom: 0.5rem; font-size: 0.9375rem; }
.cap span { margin-left: 0.25rem; font-weight: 600; color: var(--ds-ink-muted); }
.card { padding: 1rem; border: 1px solid var(--ds-line); border-radius: 0.875rem; background: var(--ds-surface-raised); }
.card.is-stuck { border: 2px solid var(--ds-danger); }
.list { overflow: hidden; border: 1px solid var(--ds-line); border-radius: 0.875rem; background: var(--ds-surface-raised); }
.row { display: flex; align-items: center; gap: 0.875rem; min-height: 4.25rem; padding: 0.625rem 0.875rem; }
.row + .row { border-top: 1px solid var(--ds-line); }
.tile { flex: none; display: grid; place-items: center; width: 2.75rem; height: 2.75rem; border-radius: 0.75rem; background: var(--ds-surface-muted); font-size: 1.375rem; }
.grow { flex: 1; min-width: 0; display: grid; line-height: 1.3; overflow-wrap: anywhere; }
.sub { font-size: 0.875rem; line-height: 1.4; color: var(--ds-ink-muted); }
.sub.waiting { font-weight: 700; color: var(--ds-warning); }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 0.625rem; margin-top: 0.75rem; }
.small { min-height: 3rem; border: 1px solid var(--ds-line-strong); border-radius: 0.75rem; font-size: 0.9375rem; font-weight: 700; }
.dock { position: fixed; inset: auto 0 0; padding: 0.75rem 1rem calc(0.75rem + env(safe-area-inset-bottom)); border-top: 1px solid var(--ds-line); background: var(--ds-surface-raised); }
.big { display: flex; align-items: center; justify-content: center; gap: 0.5rem; width: 100%; max-width: 32rem; min-height: 3.5rem; margin-inline: auto; border-radius: 0.75rem; background: var(--ds-primary); font-size: 1.0625rem; font-weight: 800; color: var(--ds-on-primary); }
.big svg { font-size: 1.375rem; }
.mt { margin-top: 0.75rem; }
</style>
