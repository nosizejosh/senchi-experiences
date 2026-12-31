<script setup lang="ts">
/**
 * A shared trip plan, /g/<code> (#99, D160, canvas "Groups · B + C's deck").
 * The day against the sky as the group sees it: every stop at its time with
 * its price, and on a stop the group is choosing, its options with who voted
 * for each. Anyone with the link reads it (no account); joining with a first
 * name and phone (D161) lets a person vote, comment and suggest, and a new
 * member first gets the open questions as quick this-or-that cards.
 * Organisers settle, ask, add suggestions, make others organisers and change
 * or book the plan in the planner. Who's coming (#100, D176) names the
 * group, with each person's choices and part of the price. The page looks for changes every 15
 * seconds while it's on screen. Not indexed; no cookies; first names only.
 * A surprise plan (#134, D180) shows nothing of itself until you join:
 * whoever opens the link might be the guest of honour. A trip a tour
 * organiser opened to join (#892, D416) shows someone new its day and a way
 * to take a place (OpenTrip), and nothing about anyone going. A plan on Ask to
 * join (#1130, D428) shows someone outside its day and a way to ask (GroupAsk);
 * its organisers let each one in here (GroupDoor).
 */
import { groupError, stillOpen, useGroupApi, readGroupToken, type GroupStopView, type GroupView } from '../../composables/useGroup'

definePageMeta({ layout: 'guest', auth: false })

const route = useRoute()
const code = String(route.params.code ?? '')
const appName = useSiteBrand().name
if (!GROUP_CODE.test(code)) throw createError({ statusCode: 404, statusMessage: 'Plan not found', fatal: true })
const { data, error } = await useFetch<GroupView>(`/api/groups/${code}`, { key: `group-${code}` })
if (error.value || !data.value) throw createError({ statusCode: 404, statusMessage: 'Plan not found', fatal: true })
const view = ref<GroupView>(data.value)
/* A surprise's own minutes (kept when made), else System's for a new one (#662, D276) */
const opensBefore = computed(() => view.value.surprise?.openBefore ?? view.value.surpriseOpensBefore)
useThemeSkin(computed(() => view.value.tokens ? { slug: view.value.theme, tokens: view.value.tokens as ThemeTokens } : null))

const api = useGroupApi(code)
const title = computed(() => view.value.name || view.value.occasion)
const longDay = (iso: string) => !iso ? '' : formatDate(new Date(`${iso}T00:00:00Z`), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const shortDay = (iso: string) => !iso ? '' : formatDate(new Date(`${iso}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const days = computed(() => [...new Set(view.value.stops.map(s => s.date))])
const me = computed(() => view.value.me)
/** Someone new on a trip open to join (#892): the server sends no names, and the page is OpenTrip */
const openToMe = computed(() => !!view.value.open && !me.value)
/** Someone who has to ask to join (#1130): the server sends no names, and the page is GroupAsk */
const askFirst = computed(() => !!view.value.ask && !me.value)
const organisers = computed(() => view.value.members.filter(m => m.organiser).map(m => m.firstName))
const listWords = (names: string[]) => names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? ''
// Open by the server's word and the clock: a vote can close between two looks
const now = ref(Date.now())
const openQuestions = computed(() => view.value.questions.filter(q => stillOpen(q, now.value)))
const toAnswer = computed(() => me.value ? openQuestions.value.filter(q => !q.mine).length : 0)
/** The undecided question on a stop, open or waiting to be settled */
const questionFor = (slug: string) => {
  const q = view.value.questions.find(x => x.stop === slug && !x.settledOption)
  return q ? { ...q, open: stillOpen(q, now.value) } : null
}
const commentsOn = (slug: string) => view.value.comments.filter(c => c.stop === slug).length
const lastComment = (slug: string) => view.value.comments.filter(c => c.stop === slug).at(-1) ?? null
const faceOf = (id: string) => view.value.members.find(m => m.id === id)?.face ?? '?'
const nameOf = (id: string) => view.value.members.find(m => m.id === id)?.firstName ?? 'Guest'
function priceLine(s: GroupStopView): string {
  if (s.amountPesewas == null) return 'Price to confirm'
  return s.units && s.units > 1 && s.unitPricePesewas ? `${formatCedis(s.amountPesewas)} · ${s.units} × ${formatCedis(s.unitPricePesewas)}` : formatCedis(s.amountPesewas)!
}
const totalWords = computed(() => {
  const t = view.value.total
  if (!t) return null
  if (t.totalPesewas == null && !t.pricedTotalPesewas) return 'Prices to confirm'
  return t.totalPesewas != null ? `${formatCedis(t.totalPesewas)} for ${view.value.guests}` : `${formatCedis(t.pricedTotalPesewas) || 'GH₵0'} so far for ${view.value.guests}`
})

/* The member's token is on this phone: ask again as them, then keep looking for changes */
async function refresh(full = false) {
  now.value = Date.now()
  try {
    const r = await api.get(full ? undefined : view.value.version, { stamp: view.value.booking?.stamp, check: checking, open: view.value.open?.state })
    if ('same' in r) return
    const known = new Set(view.value.questions.map(q => q.id))
    // They asked, and an organiser let them in while this page was open
    if (r.me && view.value.ask?.mine?.state === 'waiting') letIn.value = true
    view.value = r
    // A new question comes up: a member gets the cards for it, unless a sheet is open (D160)
    if (r.me && !joining.value && !stopOpen.value && !people.value && !roster.value && !flightsOpen.value && r.questions.some(q => !known.has(q.id) && stillOpen(q) && !q.mine)) deckOpen.value = true
  }
  catch { /* no signal: the page shows what it last had */ }
}
/** Let in just now: said once, at the top of the plan they can read now */
const letIn = ref(false)
/* Back from Paystack (#101): for two minutes, each look also asks the server to check my share with Paystack */
let checking = false
let poll: ReturnType<typeof setInterval> | undefined
const ready = ref(false)
onMounted(async () => {
  if (route.query.paid === '1') {
    checking = true
    setTimeout(() => { checking = false }, 120_000)
  }
  if (readGroupToken(code)) await refresh(true)
  ready.value = true
  poll = setInterval(() => { if (document.visibilityState === 'visible') refresh() }, GROUP_POLL_MS)
  document.addEventListener('visibilitychange', onVisible)
})
function onVisible() {
  if (document.visibilityState === 'visible') refresh()
}
onBeforeUnmount(() => {
  clearInterval(poll)
  document.removeEventListener('visibilitychange', onVisible)
})

/** The footer ends above the bar at the bottom (#841) */
const dock = ref<HTMLElement | null>(null)
useDockSpace(dock, { guess: '12rem', on: () => !view.value.locked && !openToMe.value && !askFirst.value })

/* Sheets, each loaded only when opened */
const joining = ref(false)
const deckOpen = ref(false)
const stopOpen = ref<GroupStopView | null>(null)
const people = ref<null | 'people' | 'suggest'>(null)
const surpriseOpen = ref(false)
const roster = ref(false)
/** My flights, and everyone's for organisers (#644, D298); until the trip is booked, when the cars are too */
const flightsOpen = ref(false)
const flightsOn = computed(() => !!view.value.flights?.open && (view.value.flights.ways.in || view.value.flights.ways.out || !!view.value.flights.mine.in || !!view.value.flights.mine.out))
const flightMoved = computed(() => (['in', 'out'] as const).some(w => view.value.flights?.mine[w]?.day === null))
/** How many go on a stop when people skip it (D176); null when it's the whole group */
const goingOn = (slug: string) => view.value.skippable.includes(slug) ? (view.value.plan.stops.find(x => x.product === slug)?.guests ?? null) : null
const comingBusy = ref(false)
async function coming() {
  if (comingBusy.value) return
  comingBusy.value = true
  try {
    await api.act({ do: 'coming' })
  }
  catch (e) {
    useGuestToast().add(groupError(e))
  }
  await refresh(true)
  comingBusy.value = false
}
async function joined() {
  joining.value = false
  await refresh(true)
  if (openQuestions.value.some(q => !q.mine)) deckOpen.value = true
}
async function decide(id: string, add: boolean) {
  try {
    await api.act({ do: 'decide', suggestion: id, add })
  }
  catch (e) {
    useGuestToast().add(groupError(e))
  }
  await refresh(true)
}

const openSettings = ref(false)
const doorOpen = ref(false)
/** An approved organiser's phone may open this plan for people to join; the server decides */
const mayOpen = ref(false)
onMounted(() => { mayOpen.value = readOrganiserMax() > 0 })
async function openJoined() {
  await refresh(true)
  letIn.value = false
  window.scrollTo({ top: 0 })
}

const inviteUrl = () => `${location.origin}/g/${code}?utm_source=share&utm_campaign=group-invite`
const inviteText = computed(() => view.value.surprise
  ? `Help plan a surprise for ${view.value.surprise.forName}: see the day, vote and comment. Don't send this link to ${view.value.surprise.forName}.`
  : view.value.open ? `${title.value}, ${longDay(view.value.date)}. See the day and take a place.`
  : view.value.joinBy === 'ask' ? `${view.value.occasion}, ${longDay(view.value.date)}. See the day and ask to join.`
  : view.value.locked ? 'Help plan this: join to see the day, vote and comment.' : `Help plan ${title.value}, ${longDay(view.value.date)}: see the day, vote and comment.`)
/** A booking that still stands has the wishes already (#868): they can't be changed here */
const wishesSent = computed(() => !!view.value.booked || (!!view.value.booking && !['cancelled', 'refunded', 'expired'].includes(view.value.booking.status)))
const plannerLink = computed(() => `${planPath(view.value.theme)}?g=${code}`)
/** The album opens on the trip's first day, Ghana time (D240) */
const albumOpen = computed(() => !view.value.locked && !!view.value.date && new Date(now.value).toISOString().slice(0, 10) >= view.value.date)

/** The day, and the town the trip is in when its stops' places say (#1198) */
const when = () => `${longDay(view.value.date)}${view.value.town ? ` in ${view.value.town}` : ''}`
/** On Ask to join the link may be anywhere: its preview names the occasion and the day, not the name they gave the plan, which can be a person's (#1130) */
const linkTitle = computed(() => view.value.joinBy === 'ask' ? view.value.occasion : title.value)
const about = () => view.value.locked ? 'A plan shared with you. Join to see it.' : openToMe.value ? `${when()}, with ${view.value.open!.organiser?.name ?? 'your organiser'}. See the day and take a place.` : view.value.joinBy === 'ask' ? `${longDay(view.value.date)}. See the day and ask to join.` : `The plan for ${when()}. Vote on the choices and comment.`
useSeoMeta({
  title: () => openToMe.value ? `${title.value}, ${shortDay(view.value.date)} · ${appName}` : `${linkTitle.value}, planned together · ${appName}`,
  ogTitle: () => openToMe.value ? (isQuiet(view.value.theme) ? title.value : `Come along: ${title.value}`) : `${linkTitle.value}: plan it together`,
  description: about,
  ogDescription: about,
  robots: 'noindex, nofollow'
})
useHead({ titleTemplate: null, meta: [{ name: 'referrer', content: 'no-referrer' }] })
</script>

<template>
  <LazyOpenTrip v-if="openToMe" :view="view" :code="code" :ready="ready" @joined="openJoined" @changed="refresh(true)" />
  <LazyGroupAsk v-else-if="askFirst" :view="view" :code="code" :ready="ready" @changed="refresh(true)" @back="openJoined" />
  <div v-else class="pb-6 font-sans">
    <div class="mx-auto max-w-xl px-4">
      <div class="flex min-h-[52px] items-center justify-between gap-2">
        <span class="text-sm font-bold text-theme-muted">{{ me ? `You're in as ${me.firstName}` : view.locked ? 'Planning together' : `Planning together · ${view.members.length} in` }}</span>
        <ShareButton label="Invite" :title="`${linkTitle}, ${shortDay(view.date)}`" :text="inviteText" :url="inviteUrl" />
      </div>

      <!-- The pass -->
      <DsTicket variant="filled" stub="end" class="pass">
        <div class="p-4">
          <p class="text-xs font-semibold" :class="{ 'opacity-90': !view.locked }">Planning together<template v-if="organisers.length"> · {{ listWords(organisers) }} organise{{ organisers.length === 1 ? 's' : '' }}</template></p>
          <h1 class="mt-0.5 font-heading text-[1.5rem] font-extrabold leading-tight tracking-[-0.02em]">{{ title }}</h1>
        </div>
        <template v-if="!view.locked" #stub>
          <div class="stub">
            <span><small>When</small><b>{{ shortDay(view.date) }}</b></span>
            <span><small>Who</small><b>{{ view.guests }} {{ view.guests === 1 ? 'person' : 'people' }}</b></span>
          </div>
        </template>
      </DsTicket>

      <p v-if="letIn && me" class="letin mt-3" role="status"><b class="block font-extrabold">You're in, {{ me.firstName }}</b><span class="block text-sm">Now you can see who's coming, vote and comment.</span></p>
      <LazyGroupDoor v-if="me && !view.open" :view="view" :code="code" @changed="refresh(true)" @change="doorOpen = true" />

      <OfflineNote text="No signal. This is the plan as it was when you last opened it." class="mt-3" />

      <!-- Take part -->
      <div v-if="!me" class="join mt-4">
        <p class="text-lg font-extrabold">{{ view.locked ? 'Join to see the plan' : 'Join to vote and comment' }}</p>
        <p class="mt-0.5 text-sm text-theme-muted">{{ view.locked ? 'This plan is kept for the people planning it. Tell me your first name and number to join.' : 'Anyone with the link can read the plan. To take part, tell me your first name and number.' }}</p>
        <button type="button" class="g-btn mt-3 w-full" :disabled="!ready" @click="joining = true">Join</button>
      </div>
      <button v-else-if="toAnswer" type="button" class="answer mt-4" @click="deckOpen = true">
        <span class="font-extrabold">{{ toAnswer === 1 ? '1 quick question for you' : `${toAnswer} quick questions for you` }}</span>
        <span class="text-sm">One tap each →</span>
      </button>
      <NuxtLink v-if="view.hunt" :to="`/hunt/${code}`" class="answer mt-4">
        <span><span class="block font-extrabold">{{ view.hunt.title }}</span><span class="block text-sm">{{ view.hunt.state === 'soon' ? `Your hunt, ${shortDay(view.hunt.startsAt.slice(0, 10))} at ${view.hunt.startsAt.slice(11, 16)}. Pick your team.` : view.hunt.state === 'on' ? 'Your hunt is on.' : view.hunt.state === 'off' ? 'This hunt was called off. See why.' : 'See how your hunt ended.' }}</span></span>
        <span aria-hidden="true">→</span>
      </NuxtLink>
      <LazyOpenTripIn v-if="me && view.open" :view="view" :code="code" class="mt-4" @changed="refresh(true)" @left="openJoined" @settings="openSettings = true" />
      <button v-else-if="me?.organiser && mayOpen && !view.booked && !view.surprise" type="button" class="chip mr-2 mt-4" @click="openSettings = true">Let people join</button>
      <LazyOrganiserReward v-if="view.reward" :reward="view.reward" class="mt-4" />
      <LazyGroupMoney v-if="view.booking" :view="view" :code="code" @changed="refresh(true)" />
      <div v-if="me && !view.myPlace" class="answer mt-4">
        <span><span class="block font-extrabold">Are you coming?</span><span class="block text-sm">Put yourself on the list so the group can count you.</span></span>
        <button type="button" class="chip shrink-0" :disabled="comingBusy" @click="coming">I'm coming</button>
      </div>
      <p v-if="openQuestions.length || view.suggestions.length" class="mt-4 text-sm">
        <b v-if="openQuestions.length">{{ openQuestions.length === 1 ? '1 question open' : `${openQuestions.length} questions open` }}</b><template v-if="openQuestions.length && view.suggestions.length"> · </template><span v-if="view.suggestions.length">{{ view.suggestions.length === 1 ? '1 suggestion' : `${view.suggestions.length} suggestions` }}</span>
      </p>

      <!-- Surprise mode (D180) -->
      <div v-if="view.surprise" class="surprise mt-4">
        <p class="font-extrabold">A surprise for {{ view.surprise.forName }}</p>
        <p class="mt-0.5 text-sm">Don't send this page to {{ view.surprise.forName }}. {{ view.surprise.forName }} gets a link of their own{{ view.surprise.reveal === 'each' ? `, and each stop opens ${opensBefore === 0 ? 'as it starts' : `${opensBefore} minutes before it starts`}` : '' }}.</p>
        <button v-if="me?.organiser" type="button" class="chip mt-2" @click="surpriseOpen = true">{{ view.surprise.link ? `${view.surprise.forName}'s link and settings` : 'Settings' }}</button>
      </div>
      <button v-else-if="me?.organiser && !view.open" type="button" class="chip mt-4" @click="surpriseOpen = true">Make it a surprise</button>

      <!-- The day against the sky -->
      <template v-for="d in days" :key="d">
        <h2 class="mt-5 text-sm font-extrabold text-theme-muted">{{ days.length > 1 ? longDay(d) : 'The day' }}</h2>
        <ol class="sky mt-2">
          <li v-for="s in view.stops.filter(x => x.date === d)" :key="`${s.product}-${s.day}`" class="row">
            <span class="hour">{{ s.time }}</span>
            <button type="button" class="stop" :class="{ fork: questionFor(s.product)?.open }" @click="stopOpen = s">
              <template v-if="questionFor(s.product)">
                <span class="g-label">{{ questionFor(s.product)!.open ? 'The group is choosing' : 'To settle' }}</span>
                <span class="block font-extrabold">{{ questionFor(s.product)!.prompt }}</span>
                <span class="mt-2 block space-y-1.5">
                  <span v-for="o in questionFor(s.product)!.options" :key="o.id" class="opt" :class="{ win: questionFor(s.product)!.leading === o.id }">
                    <span class="flex-1">{{ o.label }}</span>
                    <span class="faces"><span v-for="v in o.voters.slice(0, 4)" :key="v" class="face" :title="nameOf(v)">{{ faceOf(v) }}</span></span>
                    <b>{{ o.voters.length }}</b>
                  </span>
                </span>
              </template>
              <template v-else>
                <span class="block font-extrabold">{{ s.label }}</span>
                <span v-if="s.place" class="block text-[0.8125rem] text-theme-muted">{{ s.place }}</span>
              </template>
              <span class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8125rem]">
                <span class="font-bold">{{ priceLine(s) }}</span>
                <span v-if="goingOn(s.product)" class="chip-sm">{{ goingOn(s.product) }} of {{ view.guests }} going</span>
                <span v-if="commentsOn(s.product)" class="chip-sm">{{ commentsOn(s.product) === 1 ? '1 comment' : `${commentsOn(s.product)} comments` }}</span>
                <span v-else-if="me" class="text-theme-muted underline">Comment</span>
              </span>
              <span v-if="lastComment(s.product)" class="mt-1 block truncate text-[0.8125rem] text-theme-muted">{{ lastComment(s.product)!.firstName }}: {{ lastComment(s.product)!.body }}</span>
            </button>
          </li>
        </ol>
      </template>

      <!-- What the group would like from its host (#868, D377): members only, as the server sends it -->
      <section v-if="view.wishes.length" class="mt-4 rounded-ds-l bg-ds-surface-muted p-3 text-sm text-ds-ink" aria-labelledby="wishes-h" data-wishes>
        <h2 id="wishes-h" class="font-bold">{{ wishesSent ? 'What you asked your host for' : 'Your wishes for your host' }}</h2>
        <ul class="mt-1 space-y-1">
          <li v-for="w in view.wishes" :key="w.at + w.text"><span v-if="w.at" class="mr-1.5 font-semibold tabular-nums">{{ w.at }}</span>{{ w.text }}</li>
        </ul>
        <p v-if="!wishesSent" class="mt-1.5 text-[0.8125rem] text-ds-ink-muted">I'll pass these on when the trip is booked. {{ me?.organiser ? 'Change or book opens them.' : 'The organisers can change them.' }}</p>
      </section>

      <!-- Suggestions -->
      <ul v-if="view.suggestions.length" class="mt-4 space-y-2.5">
        <li v-for="sg in view.suggestions" :key="sg.id" class="sugg">
          <p class="text-sm"><b>{{ sg.firstName }} suggests</b> {{ sg.label }}</p>
          <div v-if="me?.organiser" class="mt-2 flex gap-2">
            <button v-if="!view.booked" type="button" class="chip" @click="decide(sg.id, true)">Add it</button>
            <button type="button" class="chip" @click="decide(sg.id, false)">Not now</button>
          </div>
          <p v-else class="mt-1 text-[0.8125rem] text-theme-muted">The organisers decide.</p>
        </li>
      </ul>

      <div class="mt-5 flex flex-wrap gap-2">
        <button v-if="!view.locked" type="button" class="chip" :disabled="!ready" @click="roster = true">Who's coming · {{ view.roster.length }} of {{ view.guests }}</button>
        <button v-if="!view.locked" type="button" class="chip" :disabled="!ready" @click="people = 'people'">Who's in · {{ view.members.length }}</button>
        <button v-if="flightsOn" type="button" class="chip" @click="flightsOpen = true">{{ flightMoved ? 'Check your flight' : 'Flights' }}{{ view.flights!.added ? ` · ${view.flights!.added} added` : '' }}</button>
        <button v-if="me && !view.booked" type="button" class="chip" @click="people = 'suggest'">Suggest something</button>
        <!-- The group's album (#133, D208): a plain link for the people on the trip, from its first day -->
        <NuxtLink v-if="me && albumOpen" :to="`/g/${code}/memories`" class="chip">Memories</NuxtLink>
      </div>
      <p v-if="!view.locked" class="mt-4 text-[0.8125rem] text-theme-muted">Times are the plan; each partner confirms theirs.{{ view.booked ? '' : ` Prices are worked out on the server for ${view.guests} and change as the plan does.` }}</p>
    </div>

    <!-- The dock -->
    <div v-if="!view.locked" ref="dock" class="dock">
      <div class="mx-auto flex max-w-xl items-center justify-between gap-3 px-4">
        <div class="min-w-0">
          <p class="text-xl font-extrabold">{{ totalWords ?? (view.booked ? 'Booked' : 'Not priced yet') }}</p>
          <p v-if="view.total?.toConfirm" class="text-[0.8125rem] text-theme-muted">{{ view.total.toConfirm }} to confirm with partners</p>
        </div>
        <NuxtLink v-if="me?.organiser && !view.booked" :to="plannerLink" class="g-btn shrink-0 px-5">Change or book</NuxtLink>
      </div>
    </div>

    <LazyGroupJoinSheet v-if="joining" mode="join" :code="code" :trip-name="title" :invited-by="organisers[0] ?? null" @done="joined" @close="joining = false" />
    <LazyGroupDeck v-if="deckOpen" :view="view" :code="code" @changed="refresh(true)" @close="deckOpen = false" />
    <LazyGroupStopSheet v-if="stopOpen" :view="view" :stop="stopOpen" :code="code" @changed="refresh(true)" @join="stopOpen = null; joining = true" @close="stopOpen = null" />
    <LazyGroupSurpriseSheet v-if="surpriseOpen" :view="view" :code="code" @changed="refresh(true)" @close="surpriseOpen = false" />
    <LazyGroupRosterSheet v-if="roster" :view="view" :code="code" @changed="refresh(true)" @close="roster = false" />
    <LazyGroupFlightSheet v-if="flightsOpen && view.flights" :view="view" :code="code" @changed="refresh(true)" @close="flightsOpen = false" />
    <LazyGroupDoorSheet v-if="doorOpen" :view="view" :code="code" @changed="refresh(true)" @close="doorOpen = false" />
    <LazyOpenTripSheet v-if="openSettings" :code="code" :version="view.version" :title="title" @changed="refresh(true)" @close="openSettings = false" />
    <LazyGroupPeopleSheet v-if="people" :view="view" :code="code" :start="people" @changed="refresh(true)" @left="refresh(true)" @close="people = null" />
  </div>
</template>

<style scoped>
/* The pass itself, its notches and perforation: DsTicket (#1072) */
.pass { --tk-fill: var(--theme-accent); --tk-perf: color-mix(in srgb, currentColor 45%, transparent); --tk-stub: 7.5rem; --tk-radius: 22px; --tk-notch: 9px; color: var(--theme-accent-ink); }
.stub { display: flex; flex-direction: column; gap: 0.375rem; padding: 0.75rem; font-size: 0.875rem; }
.stub small { display: block; font-size: 0.6875rem; opacity: 0.88; }
.join { padding: 1rem; border: 2px solid var(--theme-accent); border-radius: 20px; }
.letin { padding: 0.75rem 1rem; border: 2px solid var(--theme-accent); border-radius: 18px; }
.answer { display: flex; width: 100%; align-items: center; justify-content: space-between; gap: 0.75rem; min-height: 56px; padding: 0.75rem 1rem; border-radius: 18px; background: var(--ds-surface-tint); color: var(--ds-ink); text-align: left; }
.sky { position: relative; display: flex; flex-direction: column; gap: 0.625rem; padding: 0; list-style: none; }
.sky::before { content: ''; position: absolute; left: 3.25rem; top: 0; bottom: 0; width: 0.875rem; border-radius: 0.5rem; background: linear-gradient(180deg, #fde2c4 0%, #fff1c9 14%, #cfe9f7 34%, #9fd3ee 58%, #fbd59a 84%, #f0a37a 100%); }
.row { position: relative; display: flex; align-items: flex-start; gap: 0.75rem; }
.hour { width: 2.75rem; flex: none; padding-top: 0.875rem; text-align: right; font-size: 0.75rem; font-weight: 700; color: var(--ds-ink-muted); font-variant-numeric: tabular-nums; }
.stop { flex: 1; min-width: 0; margin-left: 1.5rem; padding: 0.75rem 0.875rem; border: 1px solid var(--ds-line); border-radius: 18px; background: #fff; color: var(--ds-ink); text-align: left; box-shadow: 0 2px 8px rgb(34 34 34 / 0.05); }
.stop.fork { border: 2px solid var(--theme-accent); }
.g-label { display: block; font-size: 0.75rem; font-weight: 800; letter-spacing: 0.03em; text-transform: uppercase; color: var(--ds-ink-muted); }
.opt { display: flex; align-items: center; gap: 0.5rem; min-height: 40px; padding: 0.375rem 0.625rem; border: 1px solid var(--ds-line); border-radius: 12px; font-size: 0.875rem; }
.opt.win { border: 2px solid var(--theme-accent); }
.faces { display: inline-flex; }
.face { display: inline-grid; place-items: center; width: 1.625rem; height: 1.625rem; border-radius: 50%; background: var(--ds-surface-tint); font-size: 0.625rem; font-weight: 800; box-shadow: 0 0 0 2px #fff; }
.face + .face { margin-left: -0.375rem; }
.chip-sm { display: inline-flex; align-items: center; min-height: 1.75rem; padding: 0 0.625rem; border: 1px solid var(--ds-line); border-radius: 999px; font-weight: 700; }
.surprise { padding: 0.875rem 1rem; border-radius: 18px; background: var(--ds-surface-tint); color: var(--ds-ink); }
.sugg { padding: 0.75rem 0.875rem; border: 2px dashed var(--ds-line-strong); border-radius: 18px; }
.chip { display: inline-flex; align-items: center; min-height: 2.75rem; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-size: 0.875rem; font-weight: 700; color: var(--ds-ink); }
.g-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 52px; border-radius: 999px; background: var(--theme-accent); color: var(--theme-accent-ink); font-weight: 800; }
.g-btn:disabled { opacity: 0.6; }
.dock { position: fixed; left: 0; right: 0; bottom: 0; z-index: 20; padding: 0.875rem 0 1.125rem; border-radius: 24px 24px 0 0; background: #fff; box-shadow: 0 -4px 16px rgb(34 34 34 / 0.1); }
button:focus-visible, a:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
