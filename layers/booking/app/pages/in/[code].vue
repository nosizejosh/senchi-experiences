<script setup lang="ts">
/**
 * In your flat, /in/<code> (#66, D309, D310; canvas "In your flat", A chosen
 * 24 Dec): where the QR card in a flat leads. The phone that booked goes
 * straight in with its booking's link; any other gives the booking code and
 * the last four digits of the phone that booked, once. Then a menu by when
 * you want it, one order, and Paystack. The server prices everything and only
 * it marks anything paid; nothing is ordered without a signal. On a stay a
 * company pays for on credit there is no payment: it goes on their bill
 * (#723). A gift card can pay, and a thing can be moved or cancelled (#724). Guest page:
 * no Nuxt UI. docs/code/62-in-stay.md
 */
import type { GuestOrder, MenuItem } from '../../../server/utils/inStayOrders'

definePageMeta({ layout: 'guest', auth: false })

interface Menu { unit: string, host: string, firstName: string, guests: number, today: string, until: string, theme: string, cant: string | null, onCompany: { roomPesewas: number } | null, giftCards: boolean, items: MenuItem[], orders: GuestOrder[] }
/** One thing picked: for how many, on which days, at one time ('' any time; null once that time has gone, until they choose again) */
interface Pick { people: number, days: string[], time: string | null, /** They chose this vehicle themselves, so more people don't change it while it still fits (#1012, D419) */ own?: true, /** The ride it is a vehicle for */ ride?: string, /** The days and time they had, when this vehicle doesn't run then: back with one that does */ want?: { days: string[], time: string | null } }

const route = useRoute()
const code = String(route.params.code ?? '').toUpperCase()
const appName = useSiteBrand().name
const ask = useAskPerson()
const { data: card, error } = await useFetch<{ unit: string, host: string }>(`/api/in-stay/${code}`, { key: `in-stay-${code}` })
if (error.value || !card.value) throw createError({ statusCode: error.value?.statusCode === 429 ? 429 : 404, statusMessage: error.value?.statusCode === 429 ? 'Too many requests. Please try again in a minute.' : 'This card isn\'t in use', fatal: true })
const unit = card.value.unit

const menu = ref<Menu | null>(null)
const step = ref<'open' | 'menu' | 'order'>('open')
const problem = ref<string | null>(null)
const busy = ref(false)
const ready = ref(false)
const checking = ref(false)

/* The occasion's look, once we know whose stay it is */
const look = ref<{ slug: string, tokens: ThemeTokens | null } | null>(null)
useThemeSkin(look)
useNoLine(() => !look.value)

/* ---- this phone's pass, and what it was choosing ---- */
const PASS = `senchi:stay:${code}`
/** A new name with #1012: choices kept before it had the booking's number of people, not the guest's */
const DRAFT = `senchi:stay-draft:${code}`
const read = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const write = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v) } catch { /* private mode: it asks again next time */ } }
let pass = ''
const picks = ref<Record<string, Pick>>({})
const note = ref('')
let orderKey = ''
/** The order these picks became: once it's paid they are done with, however they came back */
let became = ''
const saveDraft = () => write(DRAFT, Object.keys(picks.value).length ? JSON.stringify({ picks: picks.value, note: note.value, became }) : null)
watch([picks, note], () => { orderKey = ''; became = ''; saveDraft() }, { deep: true, flush: 'sync' })

type Failed = { statusCode?: number, data?: { statusMessage?: string, data?: { menuChanged?: boolean, ended?: boolean } } }
const NO_SIGNAL = 'No signal, so nothing was ordered or paid. Your choices are still here. Join the flat\'s Wi-Fi and try again.'

async function load(check = false): Promise<boolean> {
  try {
    menu.value = await $fetch<Menu>(`/api/in-stay/${code}/menu`, { headers: { 'x-stay-pass': pass }, query: check ? { check: '1' } : {} })
  }
  catch (e) {
    if ((e as Failed).statusCode === 401) { pass = ''; write(PASS, null); menu.value = null; step.value = 'open' }
    return false
  }
  if (became && menu.value.orders.some(o => o.id === became && o.status === 'paid')) { picks.value = {}; note.value = '' }
  // Only what can still be ordered stays picked; a time that went is theirs to choose again, never moved for them
  const gone: string[] = []
  const moved: string[] = []
  for (const [slug, p] of Object.entries(picks.value)) {
    const i = menu.value.items.find(x => x.product === slug)
    const days = i ? p.days.filter(d => i.times.some(t => t.date === d)) : []
    if (!i || !days.length || p.people > mostPeople(i)) {
      // Another vehicle for the same ride, if one still takes them (#1012, D419): said, with its price, and the time theirs to choose
      const row = p.ride ? { key: p.ride, name: '', items: menu.value.items.filter(x => x.ride && rideKey(x.ride) === p.ride && x.product !== slug) } : null
      const other = row && lowestFor(row, p.people, p)
      if (other) {
        moved.push(`That vehicle has gone, so your ride is now ${namePick(other, { ...p, days: [''] })}, ${money(costOf(other, p.people))}. Check its day and time before you pay.`)
        const { [slug]: _was, ...others } = picks.value
        picks.value = others
        place(other, p, false)
        continue
      }
      gone.push(i?.name ?? 'Something'); const { [slug]: _gone, ...rest } = picks.value; picks.value = rest
    }
    else if (days.length < p.days.length || (p.time !== null && !timesFor(i, { ...p, days }).includes(p.time))) picks.value = { ...picks.value, [slug]: { ...p, days, time: null } }
  }
  if (gone.length) problem.value = `${gone.join(' and ')} can't be ordered any more, so I took it off. Nothing was paid.`
  if (moved.length) problem.value = [problem.value, ...moved].filter(Boolean).join(' ')
  // One vehicle a ride, should the host have made two picked things one ride meanwhile
  const seen = new Set<string>()
  for (const i of menu.value.items) {
    if (!i.ride || !picks.value[i.product]) continue
    if (seen.has(rideKey(i.ride))) { const { [i.product]: _twin, ...rest } = picks.value; picks.value = rest }
    seen.add(rideKey(i.ride))
  }
  if (step.value === 'open') step.value = 'menu'
  // Calm at once on a quiet occasion; its colours follow
  if (!look.value && menu.value.theme && isQuiet(menu.value.theme)) look.value = { slug: menu.value.theme, tokens: null }
  if (!look.value?.tokens) $fetch<Array<{ slug: string, tokens: ThemeTokens }>>('/api/themes').then((all) => { const t = all.find(x => x.slug === menu.value?.theme); if (t) look.value = { slug: t.slug, tokens: t.tokens } }).catch(() => {})
  return true
}

const booking = ref('')
const last4 = ref('')
async function openWith(body: { booking: string, token?: string, last4?: string }) {
  const r = await $fetch<{ pass: string }>(`/api/in-stay/${code}/open`, { method: 'POST', body })
  pass = r.pass
  write(PASS, pass)
  await load()
}
async function openMenu() {
  problem.value = null
  busy.value = true
  try { await openWith({ booking: booking.value.trim(), last4: last4.value.trim() }) }
  catch (e) { problem.value = (e as Failed).statusCode ? (e as Failed).data?.statusMessage ?? 'I couldn\'t open the menu just now.' : 'No signal. Join the flat\'s Wi-Fi and try again.' }
  busy.value = false
}

/* Back from Paystack, or while the host has it: look again */
let timer: ReturnType<typeof setTimeout> | undefined
const opened = Date.now()
const waitingPay = computed(() => (menu.value?.orders ?? []).find(o => o.status === 'awaiting_payment') ?? null)
async function again() {
  clearTimeout(timer)
  if (document.visibilityState === 'visible' && menu.value && step.value === 'menu') {
    await load(!!waitingPay.value?.paying)
    if (checking.value && (!waitingPay.value || Date.now() - opened > 120_000)) checking.value = false
  }
  timer = setTimeout(again, checking.value ? 4_000 : 30_000)
}
onMounted(async () => {
  ready.value = true
  const paid = route.query.paid === '1'
  if (paid) history.replaceState(history.state, '', location.pathname)
  try {
    const d = JSON.parse(read(DRAFT) ?? 'null')
    if (d?.picks && !paid && Object.values(d.picks as Record<string, Pick>).every(p => Array.isArray(p.days))) {
      picks.value = d.picks
      note.value = typeof d.note === 'string' ? d.note : ''
      became = typeof d.became === 'string' ? d.became : ''
    }
  }
  catch { /* an old draft: start again */ }
  if (paid) saveDraft()
  pass = read(PASS) ?? ''
  if (!pass || !await load(paid)) {
    // The phone that booked holds its link: the Book sheet kept it, or its booking page just passed it on
    for (const raw of [(() => { try { return sessionStorage.getItem('senchi:stay-from') } catch { return null } })(), read('senchi:last-booking')]) {
      try {
        const b = JSON.parse(raw ?? 'null')
        if (!menu.value && b?.code && b?.token) await openWith({ booking: b.code, token: b.token })
      }
      catch { /* not staying here now: ask for the code */ }
    }
  }
  if (paid && waitingPay.value) checking.value = true
  timer = setTimeout(again, checking.value ? 4_000 : 30_000)
  document.addEventListener('visibilitychange', again)
})
onBeforeUnmount(() => { clearTimeout(timer); document.removeEventListener('visibilitychange', again) })

/* ---- words ---- */
const money = (p: number) => formatCedis(p) ?? ''
const plus = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const dayName = (iso: string) => iso === menu.value?.today ? 'Today' : iso === plus(menu.value?.today ?? iso, 1) ? 'Tomorrow' : formatDate(new Date(`${iso}T00:00:00Z`), { weekday: 'long', timeZone: 'UTC' })
const WHY = { too_late: 'Too late to order for this stay.', full: 'Full for the rest of your stay.', closed: 'Not running during your stay.' }
function whenWords(i: MenuItem, left = true) {
  const first = i.times[0]
  if (!first) return WHY[i.why ?? 'closed']
  const that = i.times.filter(t => t.date === first.date)
  const hours = !first.time ? 'any time' : that.length > 1 ? `${that[0]!.time} to ${that.at(-1)!.time}` : first.time
  return `${dayName(first.date)}, ${hours}.${i.noticeHours ? ` Order ${i.noticeHours} ${i.noticeHours === 1 ? 'hour' : 'hours'} ahead.` : ''}${left && that.length === 1 && first.left < 6 && first.time ? ` ${first.left} left.` : ''}`
}
/** The menu's lines: one a thing, and one a ride whatever its vehicles (#1012, D419) */
interface Row { key: string, name: string, items: MenuItem[] }
function rowsOf(items: MenuItem[]): Row[] {
  const rows: Row[] = []
  for (const i of items) {
    const key = i.ride ? `ride:${rideKey(i.ride)}` : i.product
    const row = rows.find(x => x.key === key)
    if (row) row.items.push(i)
    else rows.push({ key, name: i.ride ?? i.name, items: [i] })
  }
  // A ride with one vehicle is that vehicle
  return rows.map(x => x.items.length === 1 ? { ...x, name: x.items[0]!.name } : { ...x, items: x.items.sort((a, b) => (a.seats ?? 0) - (b.seats ?? 0) || a.unitPricePesewas - b.unitPricePesewas) })
}
const groups = computed(() => MENU_GROUPS.map(g => ({ key: g, title: MENU_TITLE[g], rows: rowsOf((menu.value?.items ?? []).filter(i => i.group === g)) })).filter(g => g.rows.length))
/** Places it takes for that many: people, or the cars or groups they need */
const needOf = (i: MenuItem, people: number) => i.asks ? needFor(people, i.seats) : 1
const amountOf = (i: MenuItem, p: Pick) => i.unitPricePesewas * needOf(i, p.people) * p.days.length
/** The most people any one time still has room for */
function mostPeople(i: MenuItem) { return i.asks ? Math.min(i.maxPeople, Math.max(0, ...i.times.map(t => t.left)) * (i.seats ?? 1)) : Infinity }
/** The times with room for them on every day they chose */
function timesFor(i: MenuItem, p: Pick) {
  const ok = (d: string, time: string) => i.times.some(t => t.date === d && t.time === time && t.left >= needOf(i, p.people))
  return [...new Set(i.times.map(t => t.time))].filter(time => p.days.every(d => ok(d, time))).sort()
}
const unitsWords = (i: MenuItem, people: number) => countOf(needOf(i, people), i.unit)
/** Said plainly once one isn't enough: it changes what they pay. People share them out evenly */
const eachWords = (i: MenuItem, people: number) => `${unitsWords(i, people)}, up to ${Math.ceil(people / needOf(i, people))} in each`
const namePick = (i: MenuItem, p: Pick) => `${forPeople({ label: i.name, priceBasis: i.basis, people: p.people, unitLabel: i.seats ? saidLabel(unitsWords(i, p.people), p.people) : '' })}${p.days.length > 1 ? `, ${p.days.length} days` : ''}`
const toChoose = computed(() => chosen.value.filter(c => c.p.time === null))
const chosen = computed(() => (menu.value?.items ?? []).filter(i => picks.value[i.product]).map(i => ({ i, p: picks.value[i.product]!, amount: amountOf(i, picks.value[i.product]!) })))
const total = computed(() => chosen.value.reduce((n, c) => n + c.amount, 0))
const summary = computed(() => chosen.value.map(c => namePick(c.i, c.p)).join(', '))

/* ---- a ride's vehicles (#1012, D419): all that fit are shown with their price; the lowest is picked until they pick ---- */
const pickedIn = (r: Row) => r.items.find(i => picks.value[i.product]) ?? null
/** Those that can still be ordered, or all when none can */
const running = (r: Row) => { const on = r.items.filter(i => i.times.length); return on.length ? on : r.items }
/** Two of a kind that only their names tell apart */
const alike = (r: Row, i: MenuItem) => r.items.some(x => x !== i && x.unit.one === i.unit.one && x.seats === i.seats && x.by === i.by)
const fits = (i: MenuItem, people: number) => people <= mostPeople(i)
const mostIn = (r: Row) => Math.max(...r.items.map(mostPeople))
const costOf = (i: MenuItem, people: number) => i.unitPricePesewas * needOf(i, people)
/** Whether it runs on every day they have, at their time, with room */
const keeps = (i: MenuItem, w: { days: string[], time: string | null }, people: number) => w.time !== null && timesFor(i, { people, days: w.days, time: w.time }).includes(w.time)
/** The lowest price among those that keep their days and time; only when none does, among all that take them */
function lowestFor(r: Row, people: number, w?: Pick) {
  const all = r.items.filter(i => i.times.length && fits(i, people))
  const same = w ? all.filter(i => keeps(i, w.want ?? w, people)) : []
  return (same.length ? same : all).sort((a, b) => costOf(a, people) - costOf(b, people) || needOf(a, people) - needOf(b, people))[0]
}
/** Puts them in this vehicle. Never on another day or time without their say: those it can't keep are theirs to choose again */
function place(i: MenuItem, p: Pick, own: boolean) {
  const w = p.want ?? { days: p.days, time: p.time }
  const kept = keeps(i, w, p.people)
  const days = w.days.filter(d => i.times.some(t => t.date === d))
  set(i, { people: p.people, days: kept ? w.days : days.length ? days : [i.times[0]!.date], time: kept ? w.time : null, ...(i.ride ? { ride: rideKey(i.ride) } : {}), ...(own ? { own: true as const } : {}), ...(kept ? {} : { want: w }) })
}
function choose(r: Row, i: MenuItem, people: number, own: boolean) {
  const was = pickedIn(r)
  if (!was) add(i)
  const p = picks.value[(was ?? i).product]!
  const { [(was ?? i).product]: _was, ...rest } = picks.value
  picks.value = rest
  place(i, { ...p, people }, own)
}
function changeRide(r: Row, by: number) {
  const i = pickedIn(r)!
  const p = picks.value[i.product]!
  const people = p.people + by
  if (people < 1) return change(i, by)
  if (people > mostIn(r)) return
  // Theirs stays while there are enough of it: they can see what the others come to
  if (p.own && fits(i, people)) return choose(r, i, people, true)
  const next = lowestFor(r, people, p)
  if (next) choose(r, next, people, false)
}

function add(i: MenuItem) {
  // One, or the fewest it's for: how many is theirs to say, never worked out from who is staying (#1012, D419)
  const people = i.asks ? i.minPeople : menu.value!.guests
  const t = i.times.find(x => x.left >= needOf(i, people)) ?? i.times[0]!
  picks.value = { ...picks.value, [i.product]: { people, days: [t.date], time: t.time } }
}
function change(i: MenuItem, by: number) {
  const p = picks.value[i.product]!
  const people = p.people + by
  if (!i.asks || people < i.minPeople) { const { [i.product]: _off, ...rest } = picks.value; picks.value = rest }
  else if (people <= mostPeople(i)) set(i, { ...p, people })
}
/** Keeps their time while it still has room; otherwise they choose again */
function set(i: MenuItem, p: Pick) {
  const times = timesFor(i, p)
  // Any time that day is the only choice there is: nothing to ask
  picks.value = { ...picks.value, [i.product]: { ...p, time: p.time !== null && times.includes(p.time) ? p.time : times.length === 1 && times[0] === '' ? '' : null } }
}
const datesOf = (i: MenuItem) => [...new Set(i.times.map(t => t.date))]
function toggleDay(i: MenuItem, date: string) {
  const p = picks.value[i.product]!
  const days = p.days.includes(date) ? p.days.filter(d => d !== date) : [...p.days, date].sort()
  if (days.length) set(i, { ...p, days, want: undefined })
}

const orderTitle = ref<HTMLElement | null>(null)
const menuTitle = ref<HTMLElement | null>(null)
async function go(to: 'menu' | 'order', keepProblem = false) {
  if (!keepProblem) problem.value = null
  if (to === 'order') said.value = ''
  step.value = to
  await nextTick()
  window.scrollTo({ top: 0 })
  ;(to === 'order' ? orderTitle.value : menuTitle.value)?.focus({ preventScroll: true })
}
watch(() => chosen.value.length, (n) => { if (!n && step.value === 'order') go('menu', true) })

/* Paying by gift card (#724, D337): all of an order, or none of it */
const cardOpen = ref(false)
const cardCode = ref('')
const said = ref('')
async function payByCard(id: string) {
  const r = await $fetch<{ paidPesewas: number, leftOnCardPesewas: number }>(`/api/in-stay/${code}/orders/${id}/gift-card`, { method: 'POST', headers: { 'x-stay-pass': pass }, body: { code: cardCode.value } })
  cardCode.value = ''
  cardOpen.value = false
  await ordered(`Your gift card paid ${money(r.paidPesewas)}.${r.leftOnCardPesewas ? ` ${money(r.leftOnCardPesewas)} is left on it.` : ''}`)
}
/** Nothing more to pay: back to the menu, with the order on it */
async function ordered(words: string) {
  picks.value = {}
  note.value = ''
  said.value = words
  await load()
  await go('menu')
}
const cardLooksRight = () => cardCode.value.replace(/[\s-]/g, '').length >= 12
async function cardForWaiting(id: string) {
  problem.value = null
  if (!cardLooksRight()) { problem.value = 'A gift card code looks like SNX-7K2Q-M4PA-9XRT.'; return }
  busy.value = true
  try { await payByCard(id) }
  catch (e) {
    problem.value = (e as Failed).statusCode ? (e as Failed).data?.statusMessage ?? 'That gift card didn\'t go through.' : NO_SIGNAL
    await load()
  }
  busy.value = false
}
async function changedItem(words: string) {
  said.value = words
  await load()
}

async function pay() {
  problem.value = null
  if (toChoose.value.length) { problem.value = `Choose a time for ${toChoose.value.map(c => c.i.name).join(' and ')}.`; return }
  if (cardOpen.value && !cardLooksRight()) { problem.value = 'A gift card code looks like SNX-7K2Q-M4PA-9XRT.'; return }
  busy.value = true
  orderKey ||= crypto.randomUUID()
  try {
    const r = await $fetch<{ order: string, onCredit: boolean, authorizationUrl: string | null }>(`/api/in-stay/${code}/orders`, { method: 'POST', headers: { 'x-stay-pass': pass }, body: { items: chosen.value.flatMap(c => c.p.days.map(date => ({ product: c.i.product, date, time: c.p.time, people: c.p.people }))), note: note.value.trim() || undefined, idempotencyKey: orderKey, expectedTotalPesewas: total.value, ...(cardOpen.value ? { hold: true } : {}) } })
    if (r.onCredit) {
      await ordered('Ordered. It\'s on your company\'s bill, and I\'m letting your host know.')
      busy.value = false
      return
    }
    became = r.order
    saveDraft()
    if (cardOpen.value) {
      await payByCard(r.order)
      busy.value = false
      return
    }
    window.location.assign(r.authorizationUrl!)
    return
  }
  catch (e) {
    const err = e as Failed
    const said = err.statusCode ? err.data?.statusMessage ?? 'I couldn\'t open the payment just now.' : NO_SIGNAL
    // A card that was refused leaves the order waiting: the same order is paid another way, until its time runs out
    if (err.data?.data?.menuChanged || err.data?.data?.ended || (err.statusCode === 409 && !became)) { orderKey = ''; became = ''; await load() }
    problem.value = said
  }
  busy.value = false
}
async function payAgain(id: string) {
  problem.value = null
  busy.value = true
  try {
    const r = await $fetch<{ authorizationUrl: string }>(`/api/in-stay/${code}/orders/${id}/pay`, { method: 'POST', headers: { 'x-stay-pass': pass }, body: {} })
    window.location.assign(r.authorizationUrl)
    return
  }
  catch (e) { problem.value = (e as Failed).statusCode ? (e as Failed).data?.statusMessage ?? 'I couldn\'t open the payment just now.' : NO_SIGNAL }
  busy.value = false
  await load()
}

const STEPS = ['new', 'seen', 'on_way', 'done'] as const
const STEP_WORDS = computed(() => [menu.value?.onCompany ? 'Ordered' : 'Paid', 'Seen', 'On its way', 'Done'])
/** The orders to show: this stay's paid things, the soonest first, done ones last */
const shownItems = computed(() => (menu.value?.orders ?? []).filter(o => o.status === 'paid').flatMap(o => o.items.map(i => ({ ...i, onCredit: o.onCredit }))).sort((a, b) => Number(['done', 'cant'].includes(a.status)) - Number(['done', 'cant'].includes(b.status)) || `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)))
const lead = computed(() => shownItems.value.find(i => i.status !== 'done') ?? null)
const menuItem = (slug: string) => menu.value?.items.find(i => i.product === slug) ?? null
const pillWords = (i: { status: string, refundSent: boolean, cancelled: boolean, onCredit: boolean }) => i.status !== 'cant' ? STEP_WORDS.value[STEPS.indexOf(i.status as 'new')] : i.onCredit ? 'Off the bill' : i.refundSent ? 'Refunded' : 'Money coming back'
const letGo = computed(() => { const o = menu.value?.orders[0]; return o?.status === 'ended' && !o.moneyBack ? o : null })
const cameBack = computed(() => (menu.value?.orders ?? []).filter(o => o.moneyBack))

useSeoMeta({ title: `In ${unit} · ${appName}`, robots: 'noindex, nofollow' })
useHead({ titleTemplate: null, meta: [{ name: 'referrer', content: 'no-referrer' }] })
</script>

<template>
  <div class="mx-auto w-full max-w-xl px-4 pb-10 pt-5 font-sans">
    <OfflineNote text="No signal. I can't take an order until it's back; your choices stay on this phone." @back="load()" />

    <!-- Any phone but the one that booked, once -->
    <template v-if="step === 'open'">
      <p class="eyebrow">{{ unit }} · {{ card!.host }}</p>
      <h1 class="h1 font-heading">What would you like?</h1>
      <p class="lead">Food, a celebration or a day out, ordered from here and paid by MoMo or card. First, tell me which booking it's for.</p>
      <form class="card mt-4" @submit.prevent="openMenu">
        <label class="field">Booking code<input v-model="booking" name="booking" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="SNCH-7KQ2MD" required :disabled="!ready"></label>
        <p class="hint">It's in the message that confirmed your stay.</p>
        <label class="field mt-3">Last 4 digits of the phone that booked<input v-model="last4" name="last4" autocomplete="off" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" placeholder="0000" required :disabled="!ready"></label>
        <button type="submit" class="btn is-main mt-4 w-full" :disabled="busy || !ready">{{ busy ? 'One moment…' : 'Open the menu' }}</button>
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
        <p class="hint mt-3">This phone can then order until you check out. It can't see or change the booking.</p>
      </form>
      <p v-if="ask" class="mt-4 text-sm">Can't find it? <a :href="ask" class="link">Ask a person on WhatsApp</a></p>
    </template>

    <template v-else-if="menu && step === 'menu'">
      <p class="eyebrow">{{ unit }} · until {{ dayName(menu.until).toLowerCase() === 'today' ? 'today' : dayName(menu.until) }}</p>
      <h1 ref="menuTitle" class="h1 font-heading" tabindex="-1">What would you like, {{ menu.firstName }}?</h1>
      <p v-if="menu.onCompany && !menu.cant" class="lead">Order here and it goes on your company's bill for this stay, so there's nothing to pay. They'll see what was ordered.</p>
      <p v-else class="lead">Order here and pay by MoMo or card. I tell your host the moment it's paid.</p>

      <div aria-live="polite">
        <p v-if="said" class="card mt-4 text-sm font-semibold">{{ said }}</p>
        <p v-if="checking" class="card mt-4 text-sm font-semibold">Checking your payment…</p>
        <section v-else-if="waitingPay" class="card mt-4" aria-label="Not paid yet">
          <p class="text-base font-extrabold">Not paid yet: {{ money(waitingPay.totalPesewas) }}</p>
          <p class="hint">{{ waitingPay.items.map(i => i.label).join(', ') }}. I'm keeping it until {{ waitingPay.holdUntil?.slice(11, 16) }}.</p>
          <button type="button" class="btn is-main mt-3 w-full" :disabled="busy" @click="payAgain(waitingPay.id)">Pay {{ money(waitingPay.totalPesewas) }}</button>
          <template v-if="menu.giftCards">
            <button v-if="!cardOpen" type="button" class="link text-sm" @click="cardOpen = true">Pay with a gift card</button>
            <form v-else class="mt-3" novalidate @submit.prevent="cardForWaiting(waitingPay.id)">
              <label class="field">Gift card code<input v-model="cardCode" name="gift-card" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="24" placeholder="SNX-…"></label>
              <button type="submit" class="btn is-quiet mt-2 w-full" :disabled="busy">{{ busy ? 'Checking…' : 'Pay with this card' }}</button>
            </form>
          </template>
        </section>
        <p v-else-if="letGo" class="card mt-4 text-sm">{{ letGo.endedReason === 'full' ? 'That filled up before you paid, so it wasn\'t ordered.' : 'The time to pay ran out, so that order was let go. Order it again below.' }}</p>
      </div>
      <p v-for="o in cameBack" :key="o.id" class="card mt-4 text-sm font-semibold">Your payment of {{ money(o.totalPesewas) }} for {{ o.items.map(i => i.label).join(', ') }} came in too late to order it. All of it is on its way back to you.</p>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

      <section v-if="shownItems.length" class="mt-4" aria-label="Your orders">
        <div v-if="lead" class="now" :class="{ 'is-no': lead.status === 'cant' }">
          <p class="now-when">{{ dayName(lead.date) }}{{ lead.time ? ` · ${lead.time}` : '' }}</p>
          <p class="now-title">{{ lead.title }}</p>
          <p class="mt-1 text-[0.9375rem]">{{ lead.label }}</p>
          <ol v-if="lead.status !== 'cant'" class="steps">
            <li v-for="(s, n) in STEPS" :key="s" :class="{ 'is-on': STEPS.indexOf(lead.status as typeof s) >= n }" :aria-current="lead.status === s ? 'step' : undefined">{{ STEP_WORDS[n] }}</li>
          </ol>
          <p v-if="lead.line" class="mt-3 text-[0.8125rem]">{{ lead.line }}</p>
          <a v-if="lead.askPerson && ask" :href="ask" class="btn is-quiet mt-3">Ask a person on WhatsApp</a>
          <LazyStayItemChange :key="lead.id" :code="code" :pass="pass" :item="lead" :on-credit="lead.onCredit" :menu="menuItem(lead.product)" :day-name="dayName" @done="changedItem" @stale="load()" />
        </div>
        <ul v-if="shownItems.length > (lead ? 1 : 0)" class="card mt-2 py-1">
          <li v-for="i in shownItems.filter(x => x !== lead)" :key="i.id" class="orow is-wrap"><span><b>{{ i.label }}</b><span class="hint block">{{ dayName(i.date) }}{{ i.time ? `, ${i.time}` : '' }}</span></span><span class="pill">{{ pillWords(i) }}</span><LazyStayItemChange class="w-full" :code="code" :pass="pass" :item="i" :on-credit="i.onCredit" :menu="menuItem(i.product)" :day-name="dayName" @done="changedItem" @stale="load()" /></li>
        </ul>
      </section>

      <p v-if="menu.cant" class="card mt-4 text-sm font-semibold">{{ menu.cant }}</p>
      <template v-for="g in groups" :key="g.key">
        <h2 class="cap">{{ g.title }}</h2>
        <ul class="card py-1">
          <template v-for="r in g.rows" :key="r.key">
          <li v-for="i in r.items.length === 1 ? r.items : []" :key="i.product" class="item">
            <div class="min-w-0 flex-1">
              <h3 class="text-base font-bold leading-snug">{{ i.name }}<template v-if="i.by">, {{ i.by }}</template></h3>
              <p v-if="i.line" class="hint line-clamp-2">{{ i.line }}</p>
              <p class="hint">{{ whenWords(i) }}</p>
              <p class="mt-1 text-sm font-bold">{{ money(i.unitPricePesewas) }} {{ i.unitWords }}</p>
              <p v-if="i.seats && picks[i.product]" role="status" :class="needOf(i, picks[i.product]!.people) > 1 ? 'more' : 'hint'">{{ needOf(i, picks[i.product]!.people) > 1 ? `For ${picks[i.product]!.people} people: ${eachWords(i, picks[i.product]!.people)}` : unitsWords(i, picks[i.product]!.people) }}, {{ money(costOf(i, picks[i.product]!.people)) }}</p>
            </div>
            <template v-if="i.times.length && !menu.cant">
              <div v-if="picks[i.product]" class="qty" role="group" :aria-label="i.name">
                <button type="button" :aria-label="!i.asks || picks[i.product]!.people <= i.minPeople ? `Take ${i.name} off` : 'One person fewer'" @click="change(i, -1)">−</button>
                <span aria-live="polite">{{ i.asks ? picks[i.product]!.people : 1 }}<small v-if="i.asks">{{ picks[i.product]!.people === 1 ? 'person' : 'people' }}</small></span>
                <button v-if="i.asks" type="button" aria-label="One more person" :disabled="picks[i.product]!.people >= mostPeople(i)" @click="change(i, 1)">+</button>
              </div>
              <button v-else type="button" class="add" :aria-label="`Add ${i.name}`" @click="add(i)">+</button>
            </template>
          </li>
          <li v-if="r.items.length > 1" class="item is-ride">
            <div class="min-w-0 flex-1">
              <h3 class="text-base font-bold leading-snug">{{ r.name }}</h3>
              <p class="hint">{{ whenWords(pickedIn(r) ?? r.items.find(i => i.times.length) ?? r.items[0]!, false) }}</p>
              <p v-if="!pickedIn(r)" class="mt-1 text-sm font-bold">From {{ money(Math.min(...running(r).map(i => i.unitPricePesewas))) }}, for up to {{ Math.max(...running(r).map(i => i.seats ?? 0)) }} in one</p>
              <p v-else class="mt-1 text-sm font-bold">How many people?</p>
            </div>
            <template v-if="r.items.some(i => i.times.length) && !menu.cant">
              <div v-if="pickedIn(r)" class="qty" role="group" :aria-label="r.name">
                <button type="button" :aria-label="picks[pickedIn(r)!.product]!.people <= 1 ? `Take ${r.name} off` : 'One person fewer'" @click="changeRide(r, -1)">−</button>
                <span aria-live="polite">{{ picks[pickedIn(r)!.product]!.people }}<small>{{ picks[pickedIn(r)!.product]!.people === 1 ? 'person' : 'people' }}</small></span>
                <button type="button" aria-label="One more person" :disabled="picks[pickedIn(r)!.product]!.people >= mostIn(r)" @click="changeRide(r, 1)">+</button>
              </div>
              <button v-else type="button" class="add" :aria-label="`Add ${r.name}`" @click="choose(r, lowestFor(r, 1)!, 1, false)">+</button>
            </template>
            <fieldset v-if="pickedIn(r)" class="rides"><legend class="hint">Choose how you travel</legend>
              <label v-for="i in r.items" :key="i.product" class="ride" :class="{ 'is-on': picks[i.product], 'is-off': !i.times.length || !fits(i, picks[pickedIn(r)!.product]!.people) }">
                <input type="radio" :name="`ride-${r.key}`" :checked="!!picks[i.product]" :disabled="!i.times.length || !fits(i, picks[pickedIn(r)!.product]!.people)" @change="choose(r, i, picks[pickedIn(r)!.product]!.people, true)">
                <span class="min-w-0 flex-1"><b>{{ needOf(i, picks[pickedIn(r)!.product]!.people) > 1 ? eachWords(i, picks[pickedIn(r)!.product]!.people) : `${i.unit.one.charAt(0).toUpperCase()}${i.unit.one.slice(1)}, takes ${i.seats}` }}</b><span v-if="alike(r, i)" class="hint block">{{ i.name }}</span><span v-if="i.by" class="hint block">{{ i.by }}</span><span v-if="!i.times.length" class="hint block">{{ WHY[i.why ?? 'closed'] }}</span><span v-else-if="!fits(i, picks[pickedIn(r)!.product]!.people)" class="hint block">Not enough free for {{ picks[pickedIn(r)!.product]!.people }}</span></span>
                <b>{{ money(costOf(i, picks[pickedIn(r)!.product]!.people)) }}</b>
              </label>
              <p v-if="picks[pickedIn(r)!.product]!.time === null" class="more">It doesn't run at the day and time you had, so choose them on your order.</p>
              <p role="status" class="sr-only">{{ namePick(pickedIn(r)!, picks[pickedIn(r)!.product]!) }}, {{ money(costOf(pickedIn(r)!, picks[pickedIn(r)!.product]!.people)) }}</p>
            </fieldset>
          </li>
          </template>
        </ul>
      </template>
      <p v-if="!menu.items.length" class="card mt-4 text-sm">Nothing is on the menu just now. Ask a person if there's something you'd like.</p>
      <p v-if="ask" class="mt-4 text-sm">Not here? <a :href="ask" class="link">Ask a person on WhatsApp</a></p>
      <div v-if="chosen.length" class="bar">
        <p class="flex items-baseline justify-between gap-3 text-sm"><span class="min-w-0 truncate">{{ summary }}</span><b class="text-base">{{ money(total) }}</b></p>
        <button type="button" class="btn is-main mt-2 w-full" @click="go('order')">See my order</button>
      </div>
    </template>

    <form v-else-if="menu" @submit.prevent="pay">
      <button type="button" class="link text-sm" @click="go('menu')">Back to the menu</button>
      <h1 ref="orderTitle" class="h1 font-heading" tabindex="-1">Your order for {{ unit }}</h1>
      <div class="card mt-4">
        <section v-for="c in chosen" :key="c.i.product" class="osec" :aria-label="c.i.name">
          <p class="flex justify-between gap-3 text-base font-bold"><span>{{ namePick(c.i, c.p) }}</span><span>{{ money(c.amount) }}</span></p>
          <p v-if="c.i.seats && needOf(c.i, c.p.people) > 1" class="hint">{{ eachWords(c.i, c.p.people) }}.</p>
          <fieldset v-if="datesOf(c.i).length > 1" class="mt-2"><legend class="hint">Which days</legend>
            <div class="chips"><label v-for="d in datesOf(c.i)" :key="d" class="chip" :class="{ 'is-on': c.p.days.includes(d) }"><input type="checkbox" class="sr-only" :checked="c.p.days.includes(d)" :disabled="c.p.days.length === 1 && c.p.days[0] === d" @change="toggleDay(c.i, d)">{{ dayName(d) }}</label></div>
          </fieldset>
          <fieldset v-if="c.i.times.some(t => t.time)" class="mt-2"><legend class="hint">{{ c.p.days.length > 1 ? 'Each day' : dayName(c.p.days[0]!) }} at</legend>
            <div v-if="timesFor(c.i, c.p).length" class="chips"><label v-for="t in timesFor(c.i, c.p)" :key="t" class="chip" :class="{ 'is-on': c.p.time === t }"><input type="radio" class="sr-only" :name="`t-${c.i.product}`" :checked="c.p.time === t" @change="set(c.i, { ...c.p, time: t, want: undefined })">{{ t || 'Any time' }}</label></div>
            <p v-else class="hint">No time has room for {{ c.p.people }} on {{ c.p.days.length > 1 ? 'all those days' : 'that day' }}. Choose {{ c.p.days.length > 1 ? 'fewer days' : 'another day' }} or fewer people.</p>
            <p v-if="c.p.time === null && timesFor(c.i, c.p).length" class="problem">Choose a time.</p>
          </fieldset>
          <p v-else-if="datesOf(c.i).length === 1" class="hint mt-1">{{ dayName(c.p.days[0]!) }}, any time</p>
        </section>
        <label class="field mt-3">Anything your host should know?<input v-model="note" name="note" maxlength="300" autocomplete="off" placeholder="No fish, please"></label>
        <p class="mt-4 flex justify-between text-lg font-extrabold"><span>Total</span><span>{{ money(total) }}</span></p>
        <template v-if="menu.onCompany">
          <p class="hint">Nothing to pay now: it goes on your company's bill for this stay, and they'll see what was ordered. {{ total > menu.onCompany.roomPesewas ? `The bill has room for ${money(menu.onCompany.roomPesewas)} more, so take something off or ask a person.` : `It has room for ${money(menu.onCompany.roomPesewas)} more.` }}</p>
          <button type="submit" class="btn is-main mt-3 w-full" :disabled="busy || total > menu.onCompany.roomPesewas">{{ busy ? 'Ordering…' : `Order it, ${money(total)} on the bill` }}</button>
        </template>
        <template v-else>
          <p class="hint">Paid now, on top of your stay{{ cardOpen ? ', from your gift card' : ', by MoMo or card with Paystack' }}. If your host can't do something, that part comes back to you in full.{{ menu.guestChanges ? ' You can move or cancel most things yourself up to a little before their time.' : '' }}</p>
          <template v-if="menu.giftCards">
            <button v-if="!cardOpen" type="button" class="link text-sm" @click="cardOpen = true">Pay with a gift card</button>
            <div v-else class="mt-3">
              <label class="field">Gift card code<input v-model="cardCode" name="gift-card" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="24" placeholder="SNX-…"></label>
              <p class="hint mt-1">A card pays for all of an order. Anything left stays on it. <button type="button" class="link" @click="cardOpen = false">Pay another way</button></p>
            </div>
          </template>
          <button type="submit" class="btn is-main mt-3 w-full" :disabled="busy">{{ busy ? (cardOpen ? 'Checking your card…' : 'Opening Paystack…') : cardOpen ? `Pay ${money(total)} with the card` : `Pay ${money(total)}` }}</button>
        </template>
        <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      </div>
    </form>
  </div>
</template>

<style scoped>
.eyebrow { font-size: 0.75rem; font-weight: 800; letter-spacing: 0.02em; color: var(--theme-accent); }
.h1 { margin-top: 0.375rem; font-size: 1.75rem; font-weight: 800; line-height: 1.12; outline: none; }
.lead { margin-top: 0.5rem; font-size: 0.9375rem; line-height: 1.45; color: var(--ds-ink-muted); }
.more { margin-top: 0.375rem; padding: 0.375rem 0.625rem; border-radius: 0.625rem; background: var(--ds-surface-muted); font-size: 0.8125rem; font-weight: 700; line-height: 1.4; color: var(--ds-ink); }
.item.is-ride { flex-wrap: wrap; }
.rides { flex: 0 0 100%; min-width: 0; }
.ride { display: flex; align-items: center; gap: 0.625rem; min-height: 2.75rem; margin-top: 0.5rem; padding: 0.5rem 0.75rem; border: 1px solid var(--ds-line-strong); border-radius: 0.75rem; font-size: 0.875rem; color: var(--ds-ink); cursor: pointer; }
.ride input { flex: none; width: 1.125rem; height: 1.125rem; accent-color: var(--theme-accent); }
.ride.is-on { border: 2px solid var(--theme-accent); }
.ride.is-off { border-style: dashed; color: var(--ds-ink-muted); cursor: default; }
.ride:focus-within { outline: 2px solid var(--ds-focus); outline-offset: 2px; }
.hint { font-size: 0.8125rem; line-height: 1.4; color: var(--ds-ink-muted); }
.cap { margin: 1.25rem 0 0.5rem; font-size: 0.875rem; font-weight: 800; color: var(--ds-ink); }
.card { padding: 1rem; border: 1px solid var(--theme-border); border-radius: var(--ds-radius-l); background: var(--theme-surface, var(--ds-surface-raised)); color: var(--ds-ink); }
.card.py-1 { padding-block: 0.25rem; }
.item { display: flex; align-items: center; gap: 0.75rem; padding: 0.875rem 0; border-top: 1px solid var(--ds-line); }
.item:first-child, .orow:first-child, .osec:first-child { border-top: 0; }
.orow { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.75rem 0; border-top: 1px solid var(--ds-line); font-size: 0.9375rem; }
.orow.is-wrap { flex-wrap: wrap; }
.orow.is-wrap > :first-child { flex: 1; }
.osec { padding: 0.875rem 0; border-top: 1px solid var(--ds-line); }
.osec:first-child { padding-top: 0; }
.add { flex: none; width: 2.75rem; height: 2.75rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: var(--ds-surface-raised); font-size: 1.375rem; font-weight: 700; color: var(--ds-ink); }
.qty { display: flex; flex: none; align-items: center; height: 2.75rem; border: 2px solid var(--theme-accent); border-radius: 999px; font-weight: 800; }
.qty button { width: 2.625rem; height: 2.5rem; font-size: 1.25rem; color: var(--theme-accent); }
.qty button:disabled { opacity: 0.4; }
.qty span { min-width: 1.25rem; text-align: center; line-height: 1.1; }
.qty small { display: block; font-size: 0.6875rem; font-weight: 600; }
.qty span:last-child { padding-right: 0.875rem; }
.chips { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.375rem; }
.chip { position: relative; display: inline-flex; align-items: center; min-height: 2.75rem; padding: 0 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: var(--ds-surface-raised); font-size: 0.875rem; font-weight: 700; color: var(--ds-ink); cursor: pointer; }
.chip.is-on { border-color: var(--theme-accent); background: var(--theme-accent); color: var(--theme-accent-ink); }
.chip:focus-within { outline: 2px solid var(--ds-focus); outline-offset: 2px; }
.pill { flex: none; padding: 0.125rem 0.625rem; border-radius: 999px; background: var(--ds-surface-muted); font-size: 0.75rem; font-weight: 700; color: var(--ds-ink); }
.field { display: block; font-size: 0.875rem; font-weight: 700; color: var(--ds-ink); }
.field input { display: block; width: 100%; height: 3.25rem; margin-top: 0.375rem; padding: 0 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-m); background: var(--ds-surface-raised); font-size: 1.0625rem; font-weight: 600; color: var(--ds-ink); }
.field input::placeholder { color: var(--ds-ink-muted); font-weight: 500; }
.btn { display: flex; align-items: center; justify-content: center; min-height: 3.25rem; padding: 0 1rem; border-radius: 999px; font-size: 1rem; font-weight: 800; }
.btn.is-main { background: var(--theme-accent); color: var(--theme-accent-ink); }
.btn.is-main:disabled { opacity: 0.7; }
.btn.is-quiet { display: inline-flex; min-height: 2.75rem; background: var(--ds-surface-raised); font-size: 0.875rem; color: var(--ds-ink); }
.link { font-weight: 700; text-decoration: underline; }
button.link { min-height: 2.75rem; }
.problem { margin-top: 0.75rem; font-size: 0.875rem; font-weight: 600; color: var(--ds-danger); }
.now { padding: 1.125rem; border-radius: var(--ds-radius-l); background: var(--theme-accent); color: var(--theme-accent-ink); }
.now.is-no { border: 1px solid var(--theme-border); background: var(--ds-surface-raised); color: var(--ds-ink); }
.now-when { font-size: 0.8125rem; font-weight: 700; }
.now-title { margin-top: 0.375rem; font-size: 1.5rem; font-weight: 800; line-height: 1.15; }
.steps { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.375rem; margin-top: 0.875rem; font-size: 0.75rem; font-weight: 700; }
.steps li { padding-top: 0.375rem; border-top: 4px solid color-mix(in srgb, currentColor 35%, transparent); }
.steps li.is-on { border-color: currentColor; }
.bar { position: sticky; bottom: 0; z-index: 10; margin: 1.25rem -1rem -2.5rem; padding: 0.75rem 1rem 1rem; border-top: 1px solid var(--ds-line); background: var(--ds-surface-raised); color: var(--ds-ink); }
</style>
