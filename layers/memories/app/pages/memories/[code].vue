<script setup lang="ts">
/**
 * A group trip's album, /g/<code>/memories (#133, D208 to D211; canvas
 * "Memories B: the wall", D240). For the people on the trip only: the server
 * renders the wall from the album's cookie (D241), and a phone without one
 * gets a key from the group's token the first time it opens. Best of the
 * day (the most loved), everything newest first, chips for Mine, Clips and
 * Loved, and tap a face for one person's. Add photos and the viewer load on
 * the tap (D209). Looks for changes every 15 seconds while on screen. A
 * stranger, another group's member and a code that doesn't exist all see the
 * same line, so nobody learns an album is there. Not indexed.
 */
import { MEMORY_POLL_MS, wall, type WallFilter } from '../../../shared/utils/memories'
import { readAlbumKey, useMemoriesApi, type AlbumItem, type AlbumView } from '../../composables/useMemories'

definePageMeta({ path: '/g/:code/memories', layout: 'guest', auth: false })

const route = useRoute()
const code = String(route.params.code ?? '')
const appName = useSiteBrand().name
// The server reads the album's cookie: a member's wall comes in the first paint. Anyone else gets nothing here
const { data } = await useFetch<AlbumView>(`/api/memories/${code}`, { key: `album-${code}`, retry: false })
const view = ref<AlbumView | null>(data.value && 'items' in data.value ? data.value : null)
type State = 'album' | 'checking' | 'stranger' | 'before' | 'ended'
const state = ref<State>(view.value ? 'album' : 'checking')
const opensOn = ref('')
useThemeSkin(computed(() => view.value ? { slug: view.value.theme, tokens: view.value.tokens as Partial<ThemeTokens> | null } : null))
useNoLine(() => !view.value)

const api = useMemoriesApi(code)
const day = (iso: string, o: Intl.DateTimeFormatOptions) => !iso ? '' : formatDate(new Date(`${iso}T00:00:00Z`), { ...o, timeZone: 'UTC' })
const shortDay = (iso: string) => day(iso, { weekday: 'short', day: 'numeric', month: 'short' })
const longDate = (iso: string) => day(iso, { day: 'numeric', month: 'short', year: 'numeric' })

const filter = ref<WallFilter>('everyone')
// The photographer's set (#587): on its own shelf, or on the wall too for someone who asked
const setItems = computed(() => view.value?.items.filter(i => i.shelf === 'partner') ?? [])
const wallItems = computed(() => view.value?.items.filter(i => i.shelf === 'group' || view.value!.me.showPartner) ?? [])
const w = computed(() => view.value ? wall(wallItems.value, filter.value, view.value.me.id) : null)
const faceName = (id: string) => view.value?.faces.find(f => f.id === id)?.name ?? 'a friend'
const openedFromSet = ref(false)
const order = computed(() => openedFromSet.value ? setItems.value.map(i => i.id) : w.value?.shown.map(i => i.id) ?? [])
function openItem(id: string, fromSet = false) {
  openedFromSet.value = fromSet
  open.value = id
}
const altOf = (i: AlbumItem) => `${i.kind === 'clip' ? 'Clip' : 'Photo'} ${i.byName === 'a friend' ? 'from a friend' : `by ${i.byName}`}, ${i.when}`
const thumb = (i: AlbumItem) => `/api/memories/${code}/items/${i.id}?small=1`
const countWords = computed(() => {
  const n = view.value?.items.filter(i => i.shelf === 'group').length ?? 0
  return n === 1 ? '1 photo or clip' : `${n} photos and clips`
})

/** Photos whoever added them allowed (#1101, D512): our team can open those, so the line above them says so */
const publicCount = computed(() => view.value?.items.filter(i => i.publicOk).length ?? 0)

async function refresh(full = false) {
  try {
    const r = await api.get(full || !view.value ? undefined : view.value.stamp)
    if ('same' in r) return
    view.value = r
    state.value = 'album'
  }
  catch { /* no signal: the page shows what it last had */ }
}

/* Waiting on the phone (D209): sent when the page opens and when the signal returns */
const waiting = ref(0)
const dropped = ref(0)
/** Items the server refused when they were finally sent (too long, the album full): said, never dropped silently (D209) */
const refusedLater = ref<string[]>([])
async function sendWaiting() {
  const q = await import('../../lib/memoriesQueue')
  dropped.value += await q.dropOld(code)
  const r = await q.flush(code, api.headers)
  waiting.value = r.waiting
  refusedLater.value.push(...r.refused.map(x => x.why))
  if (r.sent) await refresh(true)
}
function onOnline() {
  if (waiting.value) sendWaiting()
}

let poll: ReturnType<typeof setInterval> | undefined
onMounted(async () => {
  // A phone with a key renews the cookie quietly; one with the group's token gets a key now
  if (!view.value || !readAlbumKey(code)) {
    const k = await api.key()
    if (k === 'ok') await refresh(true)
    else if (typeof k === 'object') {
      state.value = 'before'
      opensOn.value = k.before
    }
    // A key this phone kept that opens nothing any more: the album ended, or this person left the plan
    else if (!view.value) state.value = k === 'gone' ? 'ended' : 'stranger'
  }
  const { waitingHint } = await import('../../lib/memoriesQueue')
  waiting.value = waitingHint(code)
  if (waiting.value && state.value === 'album') sendWaiting()
  window.addEventListener('online', onOnline)
  poll = setInterval(() => { if (document.visibilityState === 'visible' && state.value === 'album') refresh() }, MEMORY_POLL_MS)
})
onBeforeUnmount(() => {
  clearInterval(poll)
  window.removeEventListener('online', onOnline)
})

/** The footer ends above the bar at the bottom (#841) */
const dock = ref<HTMLElement | null>(null)
useDockSpace(dock, { guess: '11rem', on: () => !!view.value && state.value === 'album' })

/* Sheets, each loaded only when opened */
const adding = ref(false)
const open = ref<string | null>(null)
const reminding = ref(false)
const inviting = ref(false)
const saveParts = ref<number | null>(null)
const saveShelf = ref<'group' | 'partner'>('group')
async function saveAll(shelf: 'group' | 'partner' = 'group') {
  try {
    const r = await api.parts(shelf === 'partner' ? 'partner' : undefined)
    saveShelf.value = shelf
    if (r.parts <= 1) window.location.href = `/api/memories/${code}/all${shelf === 'partner' ? '?shelf=partner' : ''}`
    else saveParts.value = r.parts
  }
  catch {
    useGuestToast().add({ title: 'No signal. Try Save all again when you\'re back online.', tone: 'warning' })
  }
}
const switching = ref(false)
async function showPartner(on: boolean) {
  switching.value = true
  try {
    await api.settings({ showPartner: on })
    await refresh(true)
  }
  catch {
    useGuestToast().add({ title: 'No signal. Try again when you\'re back online.', tone: 'warning' })
  }
  finally {
    switching.value = false
  }
}
async function added() {
  await refresh(true)
  const { waitingHint } = await import('../../lib/memoriesQueue')
  waiting.value = waitingHint(code)
}

useSeoMeta({
  title: () => view.value ? `Memories: ${view.value.title} · ${appName}` : `Memories · ${appName}`,
  description: 'A group trip\'s private album.',
  robots: 'noindex, nofollow'
})
useHead({ titleTemplate: null, meta: [{ name: 'referrer', content: 'no-referrer' }] })
</script>

<template>
  <div class="pb-6 font-sans">
    <div class="mx-auto max-w-xl px-4">
      <div class="flex min-h-[52px] items-center justify-between gap-2 text-sm">
        <!-- The guest of honour isn't in the group's plan (D258): the group's page has nothing for them -->
        <NuxtLink v-if="!view?.me.honour" :to="`/g/${code}`" class="back">Back</NuxtLink>
        <span v-else class="w-10" />
        <b class="text-base">Memories</b>
        <span v-if="view" class="stack" aria-hidden="true"><span v-for="f in view.faces.slice(0, 6)" :key="f.id" class="av">{{ f.face }}</span></span>
        <span v-else class="w-10" />
      </div>

      <!-- The wall -->
      <template v-if="view && state === 'album'">
        <h1 class="font-heading text-[1.375rem] font-extrabold leading-tight tracking-[-0.02em]">{{ view.title }}</h1>
        <p class="note mt-0.5">{{ shortDay(view.date) }} · {{ view.people === 1 ? 'just you' : `${view.people} of you` }} · {{ countWords }}</p>
        <p class="note mt-2 flex items-center gap-1.5"><svg class="flex-none" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg> {{ view.people === 1 ? 'Only you can open this' : `Only the ${view.people} of you can open this` }}. Not our team, the host or our partners{{ publicCount ? ', but for what one of you allowed' : '' }}.</p>
        <p v-if="publicCount" class="note mt-1">{{ publicCount === 1 ? '1 photo' : `${publicCount} photos` }} may be used publicly, because whoever added {{ publicCount === 1 ? 'it' : 'them' }} said so: our team can open {{ publicCount === 1 ? 'that one' : 'those' }}.</p>
        <p v-if="view.honour" class="waiting mt-3">{{ view.honour.inAlbum ? `${view.honour.name} has opened the album.` : `${view.honour.name} isn't in the group's plan, so they can't see this yet.` }} <button type="button" class="inline-link" @click="inviting = true">{{ view.honour.inAlbum ? 'Invite them on another phone' : `Invite ${view.honour.name}` }}</button></p>
        <OfflineNote text="No signal. This is the album as it was when you last opened it." class="mt-3" @back="refresh()" />
        <p v-if="waiting" class="waiting mt-3" role="status">{{ waiting === 1 ? '1 photo is' : `${waiting} photos are` }} waiting on this phone. I'll send {{ waiting === 1 ? 'it' : 'them' }} when the signal returns.</p>
        <p v-if="refusedLater.length" class="waiting mt-3" role="status">{{ refusedLater.length === 1 ? '1 item that waited' : `${refusedLater.length} items that waited` }} couldn't be added: {{ [...new Set(refusedLater)].join(' · ') }}</p>
        <p v-if="dropped" class="waiting mt-3" role="status">{{ dropped === 1 ? '1 item waited' : `${dropped} items waited` }} over 3 days without a signal, so I dropped {{ dropped === 1 ? 'it' : 'them' }}. Add {{ dropped === 1 ? 'it' : 'them' }} again.</p>

        <!-- The photographer's set, on its own shelf (#587, D208) -->
        <section v-if="view.partner" class="shelf mt-4" aria-labelledby="shelf-h">
          <div class="sec mt-0"><h2 id="shelf-h" class="font-extrabold">From your photographer</h2><span class="note">{{ view.partner.count }} by {{ view.partner.name }}</span></div>
          <ul v-if="!view.me.showPartner" class="grid4">
            <li v-for="i in setItems" :key="i.id">
              <button type="button" class="tile" @click="openItem(i.id, true)">
                <img v-if="i.hasSmall" :src="thumb(i)" :alt="altOf(i)" width="320" height="320" loading="lazy" decoding="async">
                <span v-else class="ph" role="img" :aria-label="altOf(i)" />
                <span v-if="i.kind === 'clip'" class="badge" aria-hidden="true">▶ {{ i.length }}</span>
                <span v-if="i.hearts" class="heart" aria-hidden="true">♥</span>
              </button>
            </li>
          </ul>
          <p v-else class="note">They're in the main album below, with everyone's.</p>
          <div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <button type="button" class="link" @click="saveAll('partner')">Save the set</button>
            <label class="toggle"><input type="checkbox" :checked="view.me.showPartner" :disabled="switching" @change="showPartner(($event.target as HTMLInputElement).checked)"> Show them in the main album</label>
          </div>
        </section>

        <div v-if="!wallItems.length" class="empty mt-5">
          <p class="font-extrabold">Nothing here yet</p>
          <p class="note mt-1">Add the first photo or clip from the trip. Everyone on it can add theirs.</p>
        </div>

        <template v-else-if="w">
          <div class="chips mt-4" role="group" aria-label="Show">
            <button type="button" class="chip" :aria-pressed="filter === 'everyone'" @click="filter = 'everyone'">Everyone</button>
            <button type="button" class="chip" :aria-pressed="filter === 'mine'" @click="filter = 'mine'">Mine {{ w.counts.mine }}</button>
            <button type="button" class="chip" :aria-pressed="filter === 'clips'" @click="filter = 'clips'">Clips {{ w.counts.clips }}</button>
            <button type="button" class="chip" :aria-pressed="filter === 'loved'" @click="filter = 'loved'"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></svg> Loved {{ w.counts.loved }}</button>
            <button v-if="filter.startsWith('face:')" type="button" class="chip" aria-pressed="true" @click="filter = 'everyone'">{{ faceName(filter.slice(5)) }}'s · Show all</button>
          </div>

          <template v-if="w.best.length">
            <div class="sec"><h2 class="font-extrabold">Best of the day</h2><span class="note">most loved</span></div>
            <div class="best" :class="`n${w.best.length}`">
              <button v-for="(i, k) in w.best" :key="i.id" type="button" class="tile" :class="{ big: k === 0 }" @click="openItem(i.id)">
                <img v-if="i.hasSmall" :src="thumb(i)" :alt="altOf(i)" width="320" height="320" :loading="k === 0 ? 'eager' : 'lazy'" decoding="async">
                <span v-else class="ph" role="img" :aria-label="altOf(i)" />
                <span class="by" aria-hidden="true">{{ i.face }}</span>
                <span v-if="i.kind === 'clip'" class="badge" aria-hidden="true">▶ {{ i.length }}</span>
                <span class="heart" aria-hidden="true">♥ {{ i.hearts }}</span>
              </button>
            </div>
          </template>

          <div class="sec"><h2 class="font-extrabold">{{ filter === 'everyone' ? 'Everything, newest first' : filter === 'mine' ? 'Yours, newest first' : filter === 'clips' ? 'Clips' : filter === 'loved' ? 'Loved' : `${faceName(filter.slice(5))}'s` }}</h2><span class="note">{{ w.shown.length }}</span></div>
          <p v-if="!w.shown.length" class="note">Nothing here yet.</p>
          <ul class="grid4">
            <li v-for="(i, k) in w.shown" :key="i.id">
              <button type="button" class="tile" @click="openItem(i.id)">
                <img v-if="i.hasSmall" :src="thumb(i)" :alt="altOf(i)" width="320" height="320" :loading="k < 8 && !w.best.length ? 'eager' : 'lazy'" decoding="async">
                <span v-else class="ph" role="img" :aria-label="altOf(i)" />
                <span class="by" aria-hidden="true">{{ i.face }}</span>
                <span v-if="i.kind === 'clip'" class="badge" aria-hidden="true">▶ {{ i.length }}</span>
                <span v-if="i.hearts" class="heart" aria-hidden="true">♥</span>
                <span v-if="i.hidden" class="off" aria-hidden="true">Not in story</span>
              </button>
            </li>
          </ul>

          <template v-if="view.faces.length > 1">
            <p class="note mt-4 text-center">Tap a face to see just their photos.</p>
            <div class="mt-2 flex flex-wrap justify-center gap-2">
              <button v-for="f in view.faces" :key="f.id" type="button" class="av big" :aria-label="`Just ${f.name}'s`" :aria-pressed="filter === `face:${f.id}`" @click="filter = `face:${f.id}`">{{ f.face }}</button>
            </div>
          </template>
        </template>

        <button type="button" class="link mt-6" @click="reminding = true">Remind me on this phone in a year</button>
      </template>

      <!-- Everyone else, alike -->
      <div v-else-if="state === 'before'" class="empty mt-5">
        <p class="font-extrabold">Memories opens on the trip's first day</p>
        <p class="note mt-1">Come back on {{ shortDay(opensOn) }} to add photos and clips. Only the people on the trip can see them.</p>
      </div>
      <div v-else-if="state === 'ended'" class="empty mt-5">
        <p class="font-extrabold">This album has ended</p>
        <p class="note mt-1">An album is kept until the day it showed, then deleted for good. If you left the group's plan, it closed to you then.</p>
      </div>
      <div v-else-if="state === 'stranger'" class="empty mt-5">
        <p class="font-extrabold">Memories</p>
        <p class="note mt-1">This album is for the people on the trip. Open it from the group's page.</p>
      </div>
      <p v-else class="note mt-5" role="status">Opening the album…</p>
    </div>

    <!-- The dock -->
    <div v-if="view && state === 'album'" ref="dock" class="dock">
      <div class="mx-auto max-w-xl px-4">
        <div class="flex gap-2.5">
          <button type="button" class="btn flex-1" @click="adding = true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg> Add photos</button>
          <button type="button" class="btn2" :disabled="!view.items.some(i => i.shelf === 'group')" @click="saveAll()"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v12M7 11l5 5 5-5M5 20h14" /></svg> Save all</button>
        </div>
        <p v-if="saveParts" class="note mt-2 text-center">The album is big, so it saves in {{ saveParts }} parts: <template v-for="n in saveParts" :key="n"><a :href="`/api/memories/${code}/all?part=${n}${saveShelf === 'partner' ? '&shelf=partner' : ''}`" class="underline" download>part {{ n }}</a>{{ n < saveParts ? ', ' : '' }}</template></p>
        <p class="note mt-2 text-center">I keep this album until {{ longDate(view.keptUntil) }}, then it is deleted for good.</p>
      </div>
    </div>

    <LazyMemoriesAddSheet v-if="adding && view" :code="code" :people="view.people" :left="view.me.left" :limits="view.limits" @changed="added" @close="adding = false; added()" />
    <LazyMemoriesViewer v-if="open && view" :id="open" :view="view" :order="order.includes(open) ? order : [open]" @changed="refresh(true)" @go="(id: string) => open = id" @close="open = null" />
    <LazyMemoriesRemind v-if="reminding" :code="code" @close="reminding = false" />
    <LazyMemoriesInvite v-if="inviting && view?.honour" :code="code" :name="view.honour.name" :in-album="view.honour.inAlbum" :days="view.limits.inviteDays" @close="inviting = false; refresh(true)" />
  </div>
</template>

<style scoped>
.back { display: inline-flex; align-items: center; min-height: 44px; font-weight: 700; color: var(--ds-ink); }
.note { font-size: 0.8125rem; line-height: 1.4; color: var(--ds-ink-muted); }
.stack { display: inline-flex; }
.av { display: inline-grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; background: var(--ds-surface-tint); color: var(--ds-ink); font-size: 0.6875rem; font-weight: 800; box-shadow: 0 0 0 2px #fff; }
.stack .av + .av { margin-left: -8px; }
.av.big { width: 44px; height: 44px; border: 0; font-size: 0.8125rem; }
.av.big[aria-pressed='true'] { box-shadow: 0 0 0 3px var(--theme-accent, var(--ds-ink)); }
.chips { display: flex; gap: 0.5rem; overflow-x: auto; padding-bottom: 2px; }
.chip { display: inline-flex; flex: none; align-items: center; gap: 0.375rem; min-height: 40px; padding: 0 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-size: 0.8125rem; font-weight: 700; color: var(--ds-ink); }
.chip[aria-pressed='true'] { border-color: var(--ds-ink); background: var(--ds-surface-tint); }
.sec { display: flex; align-items: baseline; justify-content: space-between; gap: 0.5rem; margin: 1.125rem 0 0.5rem; }
.best { display: grid; grid-template-columns: 2fr 1fr; grid-template-rows: 1fr 1fr; gap: 6px; }
.best.n1 { grid-template-columns: 1fr; grid-template-rows: auto; }
.best.n1 .tile { aspect-ratio: 16 / 10; }
.best.n2 { grid-template-rows: 1fr; grid-template-columns: 1fr 1fr; }
.best .big { grid-row: span 2; }
.best.n2 .big { grid-row: auto; }
.grid4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; margin: 0; padding: 0; list-style: none; }
.tile { position: relative; display: block; width: 100%; aspect-ratio: 1 / 1; overflow: hidden; padding: 0; border: 0; border-radius: 12px; background: linear-gradient(160deg, #cfe9f7, #0b7a78); }
.best .tile { height: 100%; }
.tile img { width: 100%; height: 100%; object-fit: cover; }
.ph { position: absolute; inset: 0; }
.by { position: absolute; left: 6px; bottom: 6px; display: inline-grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; background: #fff; color: #222; font-size: 0.5625rem; font-weight: 800; }
.badge { position: absolute; right: 6px; top: 6px; display: inline-flex; align-items: center; height: 22px; padding: 0 7px; border-radius: 999px; background: #222; color: #fff; font-size: 0.6875rem; font-weight: 700; }
.heart { position: absolute; right: 6px; bottom: 6px; display: inline-flex; align-items: center; min-width: 26px; height: 26px; padding: 0 6px; justify-content: center; border-radius: 999px; background: #fff; color: #8f2541; font-size: 0.75rem; font-weight: 800; }
.off { position: absolute; left: 6px; top: 6px; padding: 2px 6px; border-radius: 999px; background: rgb(34 34 34 / 0.85); color: #fff; font-size: 0.625rem; font-weight: 700; }
.empty { padding: 1.25rem 1rem; border-radius: 20px; background: var(--ds-surface-muted); }
.waiting { padding: 0.625rem 0.875rem; border-radius: 14px; background: var(--ds-surface-tint); color: var(--ds-ink); font-size: 0.8125rem; }
.shelf { padding: 0.875rem 0.875rem 0.5rem; border-radius: 20px; background: var(--ds-surface-muted); }
.toggle { display: inline-flex; align-items: center; gap: 0.5rem; min-height: 44px; font-size: 0.875rem; font-weight: 700; }
.toggle input { width: 20px; height: 20px; accent-color: var(--theme-accent, var(--ds-ink)); }
.inline-link { min-height: 24px; border: 0; padding: 0; background: none; font: inherit; font-weight: 700; text-decoration: underline; color: var(--ds-ink); }
.link { display: inline-flex; align-items: center; min-height: 44px; border: 0; background: none; font-size: 0.875rem; font-weight: 700; text-decoration: underline; color: var(--ds-ink); }
.dock { position: fixed; left: 0; right: 0; bottom: 0; z-index: 20; padding: 0.875rem 0 1.125rem; border-radius: 24px 24px 0 0; background: #fff; box-shadow: 0 -4px 16px rgb(34 34 34 / 0.1); }
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 0.5rem; min-height: 52px; padding: 0 1.125rem; border: 0; border-radius: 999px; background: var(--theme-accent, var(--ds-ink)); color: var(--theme-accent-ink, #fff); font-weight: 800; }
.btn2 { display: inline-flex; align-items: center; justify-content: center; gap: 0.5rem; min-height: 52px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-weight: 700; color: var(--ds-ink); }
.btn2:disabled { opacity: 0.5; }
button:focus-visible, a:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
