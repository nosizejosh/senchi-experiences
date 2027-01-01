<script setup lang="ts">
/**
 * Scout mode, /scout/<organisation> (#1103, D443, D444): a scout's prospects,
 * their visits and packs, on their own phone, with or without signal, the way
 * the host app does (D311). The page itself holds nothing about anyone, so
 * its own worker (public/scout/sw.js) can keep it; what the server gave is in
 * IndexedDB. What is done is kept on the phone first, shown at once and sent
 * now or when the signal returns. What the server can't take is shown until
 * the scout settles it, never dropped. No Nuxt UI, no auth client.
 */
import type { CheckInInput } from '../../../shared/utils/checkIns'
import type { FieldReportInput } from '../../../shared/utils/fieldReports'
import { emptyPack, sameAnswer, type FieldPhotoKind, type FieldPhotoView, type PackFields, type PackItemKey } from '../../../shared/utils/packs'
import { changedAnswers, DO, overClash, reportName, withoutClash, type ShownProspect, type Stuck } from '../../../shared/utils/phoneQueue'
import { categoryName, FIRST_CATEGORIES, PROSPECT_STATUSES, type ProspectFields, type ProspectInput, type ProspectStatus, type Pin, type VisitOutcome } from '../../../shared/utils/scouts'
import type { GoneWhy, OurPlaceView, PlaceUse, StarterView } from '../../../shared/utils/starter'

definePageMeta({ layout: 'host', auth: false })
const slug = String(useRoute().params.slug ?? '').toLowerCase()
if (!/^[a-z0-9-]{1,60}$/.test(slug)) throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })
const { home, queue, stuck, others, unsent, prospects, places, field, unheard, emergency, state, held, act, photoOff, sendAgain, takeOff } = useScoutPhone(slug)
const said = ref('')
const today = ref('')

/* ---- which screen: kept in the phone's own history, so Back goes back one screen and never out of the app ---- */
type Screen = { at: 'list' | 'help' | 'add' | 'prospect' | 'visit' | 'change' | 'pack' | 'near' | 'starter' | 'place' | 'report' | 'out', /** A prospect's, a starter place's (with `add` too), or one of ours' */ id?: string, ours?: boolean, item?: PackItemKey, stuck?: number }
const LIST: Screen = { at: 'list' }
const screen = shallowRef<Screen>(LIST)
async function go(to: Screen) {
  said.value = ''
  history.pushState({ ...history.state, scout: to }, '')
  screen.value = to
  await arrived()
  window.scrollTo(0, 0)
}
const back = () => history.back()
const popped = async (e: PopStateEvent) => {
  screen.value = (e.state as { scout?: Screen } | null)?.scout ?? LIST
  await arrived()
}
/** The new screen's title takes the focus, so a screen reader says where they are now */
async function arrived() {
  await nextTick()
  document.querySelector<HTMLElement>('.scout h1')?.focus({ preventScroll: true })
}
const shown = computed(() => prospects.value.find(p => p.id === screen.value.id) ?? null)
/** The prospect as it was when this screen opened: what a form was filled from, so what changed meanwhile is a clash and not written over */
const seen = shallowRef<ShownProspect | null>(null)
watch(screen, () => { seen.value = shown.value }, { flush: 'sync' })
// Opened again on a screen, or its prospect is gone: the list, until there is one to show
const at = computed(() => {
  const s = screen.value
  if (s.at === 'starter') return start.value ? s.at : 'near'
  if (s.at === 'place') return s.id && !start.value && !again.value ? 'near' : s.at
  return !['list', 'help', 'add', 'near', 'report', 'out'].includes(s.at) && !shown.value && s.stuck == null ? 'list' : s.at
})

/* ---- places to check, and ours (#1306) ---- */
const me = ref<Pin | null>(null)
const nearTab = ref<'check' | 'ours'>('check')
const nearUse = ref<PlaceUse | ''>('')
// As it was when the screen opened: one another scout settles meanwhile doesn't close the form they are filling in
const start = shallowRef<StarterView | null>(null)
const again = shallowRef<OurPlaceView | null>(null)
watch(screen, (s) => {
  start.value = s.id && !s.ours ? places.value.starter.find(p => p.id === s.id) ?? null : null
  again.value = s.id && s.ours ? places.value.ours.find(p => p.id === s.id) ?? null : null
}, { flush: 'sync', immediate: true })
function savePlace(f: Pin & { name: string, use: PlaceUse }) {
  const said = { ...f, provedAt: new Date().toISOString() }
  const id = again.value?.id ?? crypto.randomUUID()
  return keep(() => act({ id, name: f.name }, [again.value ? DO.placeAgain(id, { ...said, was: { name: again.value.name, use: again.value.use } }) : DO.place({ ...said, id, starter: start.value?.id ?? null })]), again.value ? `${f.name} is checked.` : `${f.name} is on our map.`, start.value ? 2 : 1)
}
const placeGone = (why: GoneWhy) => keep(() => act({ id: start.value!.id, name: start.value!.name }, [DO.starterGone(start.value!.id, why)]), 'It\'s off the list.')

/* ---- a problem from the field, and a day out (#1108) ---- */
const reportProblem = (r: Omit<FieldReportInput, 'photo'>, photo: Blob | null, unfound: boolean) => keep(async () => {
  const picture = photo ? { id: crypto.randomUUID(), blob: photo } : null
  // Two things, so the report never waits for its picture
  await act({ id: r.id, name: reportName(r.kind) }, [DO.report({ ...r, photo: !!picture }), ...(picture ? [DO.reportPhoto(r.id, picture.id)] : [])], picture ? [picture] : [])
}, `Your report is kept, and goes as soon as there is signal.${unfound ? ' Where you are isn\'t in it: your phone didn\'t say.' : ''}`)
const goOut = (c: CheckInInput) => keep(() => act({ id: c.id, name: 'your check-in' }, [DO.checkIn(c)]), c.where ? 'You are checked in.' : 'You are checked in, without where you are: your phone didn\'t say.')
// Asked once more: a tap in a pocket would call off whoever looks for them
const comeBack = (id: string) => window.confirm('Back safely? After this nobody looks for you.') && keep(() => act({ id, name: 'your check-out' }, [DO.checkOut(id, new Date().toISOString())]), 'You are checked out.', 0)
const fieldOn = computed(() => !!home.value?.field?.on)

/* ---- the list ---- */
const ORDER: ProspectStatus[] = ['agreed', 'talking', 'found', 'declined']
/** What guests keep asking the guide for comes first (#1128, D516), the most asked for at the top, and isn't listed again below */
const asked = (r: ShownProspect) => r.status === 'declined' ? 0 : home.value?.wanted?.[r.id] ?? 0
const sections = computed(() => [
  { key: 'wanted', title: 'Guests are asking for these', list: prospects.value.filter(r => asked(r)).sort((a, b) => asked(b) - asked(a)) },
  ...ORDER.map(s => ({ key: s, title: PROSPECT_STATUSES[s], list: prospects.value.filter(r => r.status === s && !asked(r)) }))
].filter(s => s.list.length))
const openAreas = computed(() => home.value?.areas.filter(a => a.open) ?? [])
const under = (r: ShownProspect) => [categoryName(r.category, home.value?.categories ?? FIRST_CATEGORIES), ...(asked(r) ? [`${asked(r)} people asked`] : []), r.waiting ? 'waiting to send' : r.pack?.status === 'submitted' ? r.check?.stage === 'passed' ? 'passed' : 'pack sent' : r.check?.stage === 'returned' ? 'pack sent back to you' : r.visits[0] ? `visited ${agoWords(r.visits[0].visitedAt, today.value)}` : `found ${agoWords(r.foundAt, today.value)}`].join(' · ')
const clock = (iso: string) => iso.slice(11, 16)

/* ---- what they do ---- */
const fixing = computed(() => stuck.value.find(s => s.seq === screen.value.stuck) ?? null)
/** The form's answers: a prospect as it is, or as they tried to have it */
const formFrom = computed((): (ProspectInput & { id: string }) | null => {
  const e = fixing.value?.entry
  if (e?.kind === 'add') return e.send.body
  const p = shown.value
  return p && { ...p, ...(e?.kind === 'change' ? e.send.body.change : {}) }
})
/** Kept on the phone first, and only then is the form left: one the phone can't keep stays as it was, and says so */
const trouble = ref('')
let keeping = false
async function keep(work: () => Promise<unknown>, done: string, leave = 1) {
  if (keeping) return false
  keeping = true
  trouble.value = ''
  try {
    await work()
    // How many screens back: a form opened from a place's own screen leaves both
    if (leave) history.go(-leave)
    said.value = done
    return true
  }
  catch {
    trouble.value = 'Your phone couldn\'t keep that. It may be full: make some room, then save again.'
    return false
  }
  finally {
    keeping = false
  }
}
/** Photos being made smaller: the page does it, so leaving the form doesn't lose one */
const shrinking = ref(0)
async function keepPhoto(p: { id: string, name: string }, file: Blob, kind: FieldPhotoKind, takenBy: string | null) {
  shrinking.value++
  trouble.value = ''
  const small = await smallerPhoto(file).catch(() => null)
  const id = crypto.randomUUID()
  if (!small) trouble.value = `That photo of ${p.name} didn't open, so it wasn't kept. Take it again.`
  else {
    try {
      await act(p, [DO.photo(p.id, { id, kind, takenBy })], [{ id, blob: small }])
      said.value = 'The photo is kept.'
    }
    catch { trouble.value = `Your phone couldn't keep the photo of ${p.name}. It may be full: make some room, then take it again.` }
  }
  shrinking.value--
}
async function add(f: ProspectFields, photo: Blob | null) {
  const p = { id: crypto.randomUUID(), name: f.name }
  const starter = start.value?.id
  // The prospect first: whatever becomes of its photo, it is kept
  if (await keep(() => act(p, [DO.add({ ...f, id: p.id, foundAt: new Date().toISOString(), ...(starter ? { starter } : {}) })]), `${f.name} is saved.`, starter ? 2 : 1) && photo) await keepPhoto(p, photo, 'photo', null)
}
function change(f: ProspectFields) {
  const s = fixing.value
  const p = seen.value
  return keep(async () => {
    if (s?.entry.kind === 'add') return await sendAgain({ ...s.entry, name: f.name, send: { ...s.entry.send, body: { ...s.entry.send.body, ...f } } })
    if (!p) return
    const c = changedAnswers<ProspectFields>(p, f, sameAnswer)
    if (s?.entry.kind === 'change') return await (c ? sendAgain({ ...s.entry, name: f.name, send: { ...s.entry.send, body: c } }) : takeOff(s))
    if (c) await act({ id: p.id, name: f.name }, [DO.change(p.id, c.change, c.was)])
  }, 'Saved.')
}
function visit(outcome: VisitOutcome, note: string | null) {
  const p = shown.value!
  return keep(() => act(p, [DO.visit(p.id, { id: crypto.randomUUID(), outcome, note, visitedAt: new Date().toISOString() })]), 'Your visit is saved.')
}
function answer(a: Partial<PackFields>) {
  const p = seen.value!
  const c = changedAnswers<PackFields>(p.pack ?? emptyPack(p.category), a, sameAnswer)
  return keep(async () => { if (c) await act(p, [DO.pack(p.id, c.change, c.was)]) }, 'Saved.')
}
async function takePhotoOff(v: FieldPhotoView) {
  if (window.confirm('Take this photo off?')) await keep(() => photoOff(shown.value!, v), 'The photo is off.', 0)
}
const sendPack = () => keep(() => act(shown.value!, [DO.send(shown.value!.id, shown.value!.check?.stage === 'returned' ? shown.value!.check.id : null)]), 'The pack is on its way to us.', 0)
const takeBack = () => keep(() => act(shown.value!, [DO.back(shown.value!.id)]), 'You can change it again.', 0)

/* ---- what the server didn't take ---- */
const canChange = (s: Stuck) => s.entry.kind === 'add' || (s.entry.kind === 'change' && prospects.value.some(p => p.id === s.entry.prospect))
async function drop(s: Stuck) {
  // Keep what's there: only the answers that clashed. The others they wrote with them still go
  const rest = withoutClash(s)
  if (rest) return await sendAgain(rest)
  const words = s.reason === 'changed' ? '' : s.entry.kind === 'add' ? `Take ${s.entry.name} off this phone? It was never sent, nor was anything you did to it.` : 'Take this off your phone? It was never sent.'
  if (!words || window.confirm(words)) await takeOff(s)
}

/* ---- this phone ---- */
const pwa = useNuxtApp().$pwa as { showInstallPrompt?: boolean, install?: () => Promise<unknown> } | undefined
const install = ref<'hidden' | 'prompt' | 'iphone'>('hidden')
watch(() => pwa?.showInstallPrompt, (v) => { if (v && install.value === 'hidden') install.value = 'prompt' })
async function signOut() {
  const n = unsent.value
  if (!window.confirm(n ? `${n} ${n === 1 ? 'thing hasn\'t' : 'things haven\'t'} been sent and will be lost. Sign out anyway?` : 'Sign out? Your prospects are cleared from this phone.')) return
  await clearScoutPhone()
  window.location.assign('/logout')
}

const tick = () => { today.value = new Date().toISOString().slice(0, 10) }
onMounted(() => {
  tick()
  // A reload opens the list; the screens behind it are still in the phone's history
  history.replaceState({ ...history.state, scout: LIST }, '')
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true
  if (!standalone) install.value = /iPhone|iPad|iPod/.test(navigator.userAgent) ? 'iphone' : pwa?.showInstallPrompt ? 'prompt' : 'hidden'
  document.addEventListener('visibilitychange', tick)
  window.addEventListener('popstate', popped)
})
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', tick)
  window.removeEventListener('popstate', popped)
})
useSeoMeta({ title: 'Scout', robots: 'noindex, nofollow' })
useHead({ titleTemplate: null, link: [{ rel: 'manifest', href: `/scout/${slug}/manifest.webmanifest`, tagPriority: 'critical' }], meta: [{ name: 'theme-color', content: '#ad3d14' }] })
</script>

<template>
  <div class="scout">
    <p class="sr-only" role="status">{{ said }}</p>
    <p v-if="trouble" class="trouble" role="alert"><span>{{ trouble }}</span><button type="button" class="icon" aria-label="Close" @click="trouble = ''"><ScoutIcon name="close" /></button></p>
    <ScoutHelp v-if="at === 'help' && home?.help" :html="home.help" @close="back" />
    <ScoutAdd v-else-if="at === 'add' && home" :home="home" :prospects="prospects" :start="start" @save="add" @close="back" />
    <ScoutNear v-else-if="at === 'near'" v-model:tab="nearTab" v-model:use="nearUse" :starter="places.starter" :ours="places.ours" :me="me" :today="today" @me="p => { me = p }" @open="id => go({ at: 'starter', id })" @place="id => go({ at: 'place', id, ours: true })" @add="go({ at: 'place' })" @close="back" />
    <ScoutStarter v-else-if="at === 'starter' && start" :place="start" :me="me" @prospect="go({ at: 'add', id: start!.id })" @map="go({ at: 'place', id: start!.id })" @gone="placeGone" @close="back" />
    <ScoutPlaceForm v-else-if="at === 'place' && home" :home="home" :start="start" :again="again" @save="savePlace" @close="back" />
    <ScoutAdd v-else-if="at === 'change' && home && formFrom" :home="home" :prospects="prospects" :from="formFrom" :there="fixing?.entry.kind !== 'add'" @save="change" @close="back" />
    <FieldReportForm v-else-if="at === 'report' && home?.field" :field="home.field" @save="reportProblem" @close="back" />
    <CheckInForm v-else-if="at === 'out' && home?.field" :field="home.field" @save="goOut" @close="back" />
    <ScoutVisit v-else-if="at === 'visit' && shown" :prospect="shown" @save="visit" @close="back" />
    <ScoutPackItem v-else-if="at === 'pack' && screen.item && shown && home" :key="screen.item" :item="screen.item" :prospect="shown" :home="home" :slug="slug" :taking="shrinking > 0" @save="answer" @photo="(file, kind, by) => keepPhoto(shown!, file, kind, by)" @off="takePhotoOff" @close="back" />
    <ScoutPack v-else-if="at === 'pack' && shown && home" :prospect="shown" :home="home" :today="today" @open="item => go({ at: 'pack', id: shown!.id, item })" @send="sendPack" @back="takeBack" @close="back" />
    <ScoutProspect v-else-if="at === 'prospect' && shown && home" :prospect="shown" :home="home" :slug="slug" :today="today" @visit="go({ at: 'visit', id: shown.id })" @change="go({ at: 'change', id: shown.id })" @pack="go({ at: 'pack', id: shown.id })" @close="back" />

    <template v-else>
      <header class="top">
        <div>
          <h1 tabindex="-1">Your prospects</h1>
          <p v-if="home" class="sub">{{ openAreas.length ? openAreas.map(a => a.name).join(', ') : 'No open area yet' }}</p>
        </div>
        <div class="right">
          <span v-if="state === 'ok' && home" class="state">Up to date · {{ clock(home.at) }}</span>
          <button v-if="home?.help" type="button" class="icon" aria-label="Help" @click="go({ at: 'help' })"><ScoutIcon name="help" /></button>
        </div>
      </header>
      <p v-if="state === 'offline'" class="net" role="status"><ScoutIcon name="nosignal" /><span><b>No signal.</b> {{ home ? 'Carry on: everything is kept on this phone and sent when it\'s back.' : 'This opens once your phone has had signal.' }}</span></p>
      <p v-if="queue.length && state !== 'loading'" class="net is-wait" role="status"><span>{{ queue.length }} waiting to send<template v-if="held"><br>{{ held }}</template></span></p>
      <p v-if="others && (state === 'ok' || state === 'not-yours')" class="net is-wait">{{ others }} waiting from someone else who used this phone. {{ others === 1 ? 'It goes' : 'They go' }} when they sign in here again.</p>

      <main class="body">
        <!-- Signed out or no longer a scout, a safety report can't go: that comes first, with the numbers to ring -->
        <FieldReportCards v-if="(state === 'signed-out' || state === 'not-yours') && unheard.length" :reports="unheard" :emergency="emergency" :today="today" :why="state" />
        <!-- And somebody out can still say they are back: it is kept, and goes once they sign in -->
        <CheckInCard v-if="state === 'signed-out' && (field.checkIn || field.leaving)" :shown="field" :on="false" :grace-minutes="home?.field?.graceMinutes ?? 0" signed-out @out="comeBack" />
        <section v-if="state === 'signed-out'" class="card"><h2>Sign in to scout</h2><p class="sub">{{ unsent ? 'What you did is still on this phone, and is sent once you sign in.' : 'For the people who find our partners.' }}</p><a :href="`/signin?redirect=${encodeURIComponent(`/scout/${slug}`)}`" class="big mt">Sign in</a></section>
        <section v-else-if="state === 'not-yours'" class="card"><h2>This is for scouts</h2><p class="sub">Ask whoever invited you to add you as a scout.</p></section>
        <p v-else-if="!home && state === 'loading'" class="sub">Opening your prospects…</p>

        <template v-if="home && state !== 'signed-out'">
          <ScoutStuck v-for="s in stuck" :key="s.seq" :stuck="s" :emergency="emergency" :categories="home?.categories" :can-change="canChange(s) && !['id', 'sent'].includes(s.reason)" :can-open="!!s.theirs && prospects.some(p => p.id === s.theirs)" @change="go({ at: 'change', id: s.entry.prospect, stuck: s.seq })" @open="go({ at: 'prospect', id: s.theirs! })" @again="sendAgain(s.entry)" @mine="sendAgain(overClash(s))" @off="drop(s)" />

          <FieldReportCards v-if="field.reports.length" :reports="field.reports" :emergency="emergency" :today="today" />
          <CheckInCard v-if="fieldOn || field.checkIn || field.leaving" :shown="field" :on="fieldOn" :grace-minutes="home.field?.graceMinutes ?? 0" @in="go({ at: 'out' })" @out="comeBack" />

          <button v-if="openAreas.length" type="button" class="card near" @click="go({ at: 'near' })">
            <span class="tile"><ScoutIcon name="map" /></span>
            <span class="grow"><b>Places to check</b><span class="sub">{{ places.starter.length ? `${places.starter.length} near you nobody has checked` : 'Put a place on our map' }}</span></span>
            <ScoutIcon name="next" class="go" />
          </button>

          <section v-if="!openAreas.length" class="card"><h2>You aren't on an open area yet</h2><p class="sub">Whoever invited you puts you on one. Then you can start adding.</p></section>
          <section v-else-if="!prospects.length && !stuck.length" class="card"><h2>Who have you spotted?</h2><p class="sub">A weaver, a cook, a boat, a farm: stand at the gate and tap Add a prospect. It takes under a minute, and you don't need signal.</p></section>

          <!-- Wanted, and no scout's yet (#1128, D516): what guests read of it, and nothing of ours -->
          <section v-if="home.askedFor?.length" aria-labelledby="h-asked-for">
            <h2 id="h-asked-for" class="cap">Guests are asking, and nobody has it yet <span>{{ home.askedFor.length }}</span></h2>
            <ul class="list">
              <li v-for="a in home.askedFor" :key="a.path">
                <a :href="a.path" target="_blank" rel="noopener" class="row"><span class="tile"><ScoutIcon name="map" /></span><span class="grow"><b>{{ a.title }}</b><span class="sub">{{ a.asked }} people asked</span></span><ScoutIcon name="next" class="go" /></a>
              </li>
            </ul>
          </section>

          <section v-for="s in sections" :key="s.key" :aria-labelledby="`h-${s.key}`">
            <h2 :id="`h-${s.key}`" class="cap">{{ s.title }} <span>{{ s.list.length }}</span></h2>
            <ul class="list">
              <li v-for="r in s.list" :key="r.id">
                <button type="button" class="row" @click="go({ at: 'prospect', id: r.id })">
                  <span class="tile"><ScoutIcon :name="r.category" /></span>
                  <span class="grow"><b>{{ r.name }}</b><span class="sub" :class="{ 'is-waiting': r.waiting }">{{ under(r) }}</span></span>
                  <ScoutIcon name="next" class="go" />
                </button>
              </li>
            </ul>
          </section>
        </template>

        <template v-if="state !== 'loading' && state !== 'signed-out'">
          <p v-if="install === 'iphone'" class="sub">To keep this on your home screen: Share, then Add to Home Screen.</p>
          <button v-else-if="install === 'prompt'" type="button" class="wide" @click="pwa?.install?.()">Add to home screen</button>
          <div><p class="sub">This phone keeps your prospects, so they open with no signal. Signing out clears them.</p><button type="button" class="link" @click="signOut">Sign out</button></div>
        </template>
      </main>

      <div v-if="home && (fieldOn || (openAreas.length && state !== 'signed-out'))" class="dock"><div class="docked">
        <button v-if="fieldOn" type="button" class="wide" @click="go({ at: 'report' })"><ScoutIcon name="warning" />Report a problem</button>
        <button v-if="openAreas.length && state !== 'signed-out'" type="button" class="big" @click="go({ at: 'add' })"><ScoutIcon name="plus" />Add a prospect</button>
      </div></div>
    </template>
  </div>
</template>

<style src="../../assets/scout.css"></style>

<style scoped>
.near { display: flex; align-items: center; gap: 0.875rem; width: 100%; text-align: left; }
/* Side by side, or one above the other on a narrow phone, so neither's words are cut */
.docked { display: grid; grid-template-columns: repeat(auto-fit, minmax(10.5rem, 1fr)); gap: 0.625rem; }
.docked > button { gap: 0.375rem; padding-inline: 0.25rem; font-size: 1rem; white-space: nowrap; }
/* Under the title, so Back is always there */
.trouble { position: fixed; inset: 3.75rem 0 auto; z-index: 3; display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; max-width: 34rem; margin-inline: auto; padding: 0.5rem 0.5rem 0.5rem 1rem; background: var(--ds-danger); font-weight: 600; line-height: 1.35; color: var(--ds-surface-raised); }
.top { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; min-height: 4rem; padding: 0.625rem 1rem; border-bottom: 1px solid var(--ds-line); background: var(--ds-surface-raised); }
.top h1 { font-size: 1.25rem; font-weight: 800; }
.top .right { display: flex; align-items: center; gap: 0.25rem; margin-right: -0.5rem; }
.state { flex: none; padding: 0.1875rem 0.625rem; border-radius: 999px; background: var(--ds-calm); font-size: 0.8125rem; font-weight: 700; white-space: nowrap; color: var(--ds-success); }
.net { display: flex; align-items: center; gap: 0.625rem; padding: 0.75rem 1rem; background: var(--ds-ink); font-size: 0.9375rem; line-height: 1.35; color: var(--ds-surface-raised); }
.net svg { flex: none; font-size: 1.25rem; }
.net.is-wait { background: var(--ds-surface-tint); font-weight: 700; color: var(--ds-warning); }
.net + .net.is-wait { border-top: 1px solid var(--ds-line); }
.body { display: flex; flex-direction: column; gap: 1.25rem; padding: 1rem 1rem 7rem; }
.cap { margin-bottom: 0.5rem; font-size: 0.9375rem; }
.cap span { margin-left: 0.25rem; font-weight: 600; color: var(--ds-ink-muted); }
</style>
