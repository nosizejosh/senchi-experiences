<script setup lang="ts">
/**
 * Guest home, v2 (#112, Direction C, D36). One question, "Escaping or
 * celebrating?", answered by tapping a postcard (the page turns to that
 * mood) or by telling the buddy in words or by voice. The words go through
 * suggestOccasions(), the first simple step of the planner (#111); nothing
 * is booked from here. Server-rendered with every occasion listed, so it
 * works without JavaScript and for crawlers. Voice uses the browser's own
 * speech-to-text and is asked for only when the mic is tapped (D37).
 * Two doors (#196): Experiences (this page) or Stays (/stays), with Make it a
 * night on the Experiences side.
 *
 * A place chosen in Tell me, on the road in Near you or on the Stays door
 * turns this page to it (#1270, D470): the line at the top, Near you and Make
 * it a night. Read from the phone after the page loads, never sent.
 */
definePageMeta({
  layout: 'guest',
  auth: false,
  // The Stays door's first address goes on to its own for good, with its days and who (#1270, D469)
  middleware: (to) => {
    if (to.query.start !== 'stays') return
    const { start: _start, ...query } = to.query
    return navigateTo({ path: '/stays', query }, { redirectCode: 301, replace: true })
  }
})

interface ThemeTile {
  slug: string
  name: string
  status: 'bookable' | 'interest'
  tokens: ThemeTokens
  tagline: string | null
}
interface ExperienceCard {
  slug: string
  name: string
  partnerName: string
  guestPricePesewas: number | null
  priceBasis: string
  durationMinutes: number | null
  photo: { src: string, alt: string, credit?: string } | null
  kind: string | null
  /** Where it happens, for travel times (#131) */
  place?: { lat: number, lng: number } | null
  /** The town that is in (#1270) */
  town?: string | null
  /** An airport pick-up (#540, D262) */
  pickup?: { bagsPerCar: number, childSeats: number | null, waitMinutes: number } | null
  /** From guests who went, once enough have (#774, D464) */
  rating?: { average: number, count: number }
}
type Choice = 'escaping' | 'celebrating'

const config = useRuntimeConfig().public
const appName = useSiteBrand().name
const [{ data: themes }, { data: experiences }, plannerRules] = await Promise.all([
  useFetch<ThemeTile[]>('/api/themes', { default: () => [], key: 'themes-list' }),
  useFetch<ExperienceCard[]>('/api/experiences', { default: () => [] }),
  // Travel estimates are System → Planner's (#661, D275)
  usePlannerRules()
])

const route = useRoute()
/*
 * Near you, from where the guest starts (#131, D182) and around where they are
 * going (#1270, D470): both kept on this phone, read after the page loads so
 * the first paint is the same for everyone; closest first once chosen. Only
 * the start ever goes to our server, for the road (`roadStart()`, D468).
 */
const { from, to, setFrom, setTo, forget } = useTrip()
const nearOpen = ref(false)
/** An airport pick-up is on sale: the planner puts it first for a guest landing at Kotoka (#540, D262) */
const hasPickup = computed(() => experiences.value.some(e => !!e.pickup))
const nearRail = ref<{ toStart: () => void } | null>(null)
watch([from, to], () => nextTick(() => nearRail.value?.toStart()))
// An airport pick-up comes with a plan, not as a place to go (#540), like the /near pages
const toGo = computed(() => experiences.value.filter(e => e.kind !== 'stay_night' && e.kind !== 'transfer'))
// By the real road where a map company is chosen in System → Planner (#1270, D467); our own estimate otherwise, and until it answers
const slugs = () => experiences.value.filter(e => e.place).map(e => e.slug)
/** By the real road from where they start, where a map company is chosen. Around where they are going it is always our own estimate: To is never sent (D470) */
const known = useRoadTimes(from, slugs, () => plannerRules.value.places)
const road = computed(() => plannerRules.value.road)
/** With somewhere to go, the closest to it; else the closest to them */
const nearYou = computed(() => {
  const around = to.value ?? from.value
  return around ? byTravel(toGo.value, around, road.value, to.value ? {} : known.value) : toGo.value.map(e => ({ ...e, minutes: null as number | null }))
})
const lineOf = (e: { town?: string | null, minutes: number | null }) => to.value ? toWords(e, to.value, e.minutes) : e.minutes != null ? `${travelWords(e.minutes)} by road` : null
/** The road in the sheet is from where they start: things to do and stays, each as its card has it */
const onTheRoad = computed(() => {
  const list = experiences.value.filter(e => e.kind !== 'transfer')
  return from.value ? byTravel(list, from.value, road.value, known.value) : list
})
/** What is hours away isn't near: it is only the closest I have */
const nearTitle = computed(() => !to.value ? 'Near you' : `${shownMinutes(nearYou.value[0]?.minutes ?? 0) > road.value.reachMinutes ? 'Closest to' : 'Near'} ${to.value.name}`)
const nearHeading = ref<HTMLElement | null>(null)
function dropTo() {
  setTo(null)
  nextTick(() => nearHeading.value?.focus({ preventScroll: true }))
}
/** "From Accra, about 1 h 30": the journey, once both ends are known */
const journey = computed(() => {
  if (!from.value) return 'Where are you starting from?'
  const words = placeWords(from.value, road.value.outKm)
  if (!to.value) return words
  // The same minutes as the cards there: a map company's road when there is one
  const there = experiences.value.filter(e => e.town === to.value!.name).map(e => known.value[e.slug]).filter((m): m is number => m != null)
  const m = there.length ? Math.min(...there) : travelMinutes(from.value, to.value, road.value)
  return shownMinutes(m) === 0 ? words : `${words}, ${travelWords(m)}`
})
/**
 * Going with friends? (#1131): the box at the end of the page comes back up here with
 * `?together=1`. The occasions then say what comes next, and their links carry it to
 * the planner, which opens Plan it together once the day has its stops.
 */
const together = computed(() => route.query.together === '1')
const occasionsHeading = ref<HTMLElement | null>(null)
/** The keyboard and the screen reader go where the page goes */
const toOccasions = () => occasionsHeading.value?.focus({ preventScroll: true })
const stays = computed(() => experiences.value.filter(e => e.kind === 'stay_night'))
/** Stays within reach of where they are going, the nearest first; with none, the night is anywhere */
const staysThere = computed(() => to.value ? staysByTown(stays.value, to.value, road.value, reachFor(stays.value, to.value, road.value)).towns.flatMap(t => t.stays) : [])
const stayCards = computed(() => staysThere.value.length ? staysThere.value : stays.value)

const inMood = (m: Mood) => themes.value.filter(t => moodOf(t.slug) === m)
/*
 * Occasion groups. The two the answer cards already show (Escaping,
 * Celebrating) go last, so the tabs lead with the rest (#155).
 */
const GROUPS: { mood: Mood, title: string, color: string }[] = [
  { mood: 'work', title: 'Work and teams', color: 'var(--ds-primary)' },
  { mood: 'events', title: 'Events', color: 'var(--ds-ink)' },
  { mood: 'escaping', title: 'Escaping', color: 'var(--ds-lagoon-deep)' },
  { mood: 'celebrating', title: 'Celebrating', color: 'var(--ds-hibiscus-deep)' }
]
const groups = computed(() => GROUPS.map(g => ({ ...g, items: inMood(g.mood) })).filter(g => g.items.length))

/*
 * One choice drives the cards, the tabs and the page (#152, #155). Picking
 * a tab or a card does the same thing: its tab moves to the front and shows
 * pressed, only its postcards show, and for Escaping or Celebrating the
 * card is selected and the page turns to that mood. Work and events leave
 * the page plain.
 */
const active = ref<Mood>(GROUPS.find(g => inMood(g.mood).length)?.mood ?? 'work')
const mood = computed<Choice | null>(() => active.value === 'escaping' || active.value === 'celebrating' ? active.value : null)
const picked = ref(false)
const orderedGroups = computed(() => {
  const all = groups.value
  const first = all.find(g => g.mood === active.value)
  return first ? [first, ...all.filter(g => g !== first)] : all
})
const tablist = ref<{ $el: HTMLElement } | null>(null)
const tabsSection = ref<HTMLElement | null>(null)
async function pick(m: Mood, opts: { focusTab?: boolean, reveal?: boolean } = {}) {
  active.value = m
  picked.value = true
  await nextTick()
  const smooth = prefersReducedMotion() ? 'auto' : 'smooth'
  tablist.value?.$el.scrollTo({ left: 0, behavior: smooth })
  if (opts.focusTab) (tablist.value?.$el.querySelector(`#tab-${m}`) as HTMLElement | null)?.focus({ preventScroll: true })
  // From the cards: bring the postcards into view only if they're mostly off screen
  if (opts.reveal && tabsSection.value) {
    const r = tabsSection.value.getBoundingClientRect()
    if (r.top > window.innerHeight * 0.6) tabsSection.value.scrollIntoView({ behavior: smooth, block: 'start' })
  }
}
const choose = (m: Choice) => pick(m, { reveal: true })
const selectTab = (m: Mood) => pick(m, { focusTab: true })
/* Arrow keys move between tabs; Enter or Space picks one (manual activation, so tabs don't jump while you browse) */
function onTabKey(e: KeyboardEvent) {
  if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return
  const tabs = Array.from(tablist.value?.$el.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])
  const i = tabs.indexOf(document.activeElement as HTMLElement)
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
  tabs[next]?.focus()
  e.preventDefault()
}
const prefersReducedMotion = () => import.meta.client && window.matchMedia('(prefers-reduced-motion: reduce)').matches

// About £/$/€ for visitors from abroad, after load (#195)
const about = useApproxPrice()
const priceLine = (e: ExperienceCard) => {
  const p = formatCedis(e.guestPricePesewas)
  if (!p) return null
  const basis = priceBasisLabel(e.priceBasis)
  return basis ? `${p} ${basis}` : p
}
const hours = (m: number | null) => !m ? null : m % 60 === 0 ? `${m / 60} h` : `${Math.floor(m / 60)} h ${m % 60} min`

useThemeSkin(null)
useSeoMeta({
  title: () => `${appName}: escaping or celebrating? Trips at Senchi and the Volta`,
  description: 'Day trips, weekends and stays at Senchi in Ghana, 90 minutes from Accra and 15 minutes from the Volta lake. Tell me the occasion; I arrange the driver, the cruise, the food and the stay with licensed local partners, and you pay by mobile money or card.',
  ogTitle: `${appName}: escaping or celebrating?`,
  ogType: 'website'
})
// Who we are, for search and AI assistants (#117)
const site = useGeoSite()
useHead(() => ({ titleTemplate: null, link: [{ rel: 'canonical', href: `${site.origin}/` }], script: ldScript(organizationLd(site)) }))
</script>

<template>
  <div
    class="transition-colors duration-700 ease-out motion-reduce:transition-none"
    :class="mood === 'celebrating' ? 'bg-ds-surface-tint' : mood === 'escaping' ? 'bg-ds-calm' : ''"
  >
    <!-- The two doors on phones; wide screens have them in the header (#196) -->
    <div class="mx-auto max-w-5xl px-4 pt-4 md:hidden">
      <StartDoors />
    </div>

    <section class="mx-auto max-w-5xl px-4 pt-8 sm:pt-14">
      <p class="text-sm text-ds-ink-muted">
        {{ toName(to) }}, {{ DEFAULT_TO.country }}
      </p>
      <h1 class="mt-3 max-w-xl font-heading text-[2.625rem] font-extrabold leading-[1.04] tracking-[-0.035em] sm:text-6xl">
        Escaping or celebrating?
      </h1>
      <p class="mt-3 max-w-xl text-base text-ds-ink-muted">
        Tap one, or just tell me what you have in mind.
      </p>

      <div class="mt-6 grid max-w-xl grid-cols-2 gap-3">
        <button
          type="button"
          class="answer -rotate-[1.5deg] bg-ds-calm"
          :class="{ 'is-on': mood === 'escaping' }"
          :aria-pressed="mood === 'escaping'"
          @click="choose('escaping')"
        >
          <svg width="54" height="40" viewBox="0 0 54 40" aria-hidden="true"><circle cx="38" cy="14" r="10" fill="var(--ds-sun)" /><path d="M0 28c9 0 9-5 18-5s9 5 18 5 9-5 18-5v17H0z" fill="var(--ds-lagoon)" /></svg>
          <span class="mt-auto text-[1.375rem] font-extrabold tracking-[-0.02em]">Escaping</span>
          <span class="text-sm text-ds-ink-muted">Slow down, switch off</span>
        </button>
        <button
          type="button"
          class="answer rotate-[1.5deg] bg-ds-surface-tint"
          :class="{ 'is-on': mood === 'celebrating' }"
          :aria-pressed="mood === 'celebrating'"
          @click="choose('celebrating')"
        >
          <svg width="54" height="40" viewBox="0 0 54 40" aria-hidden="true"><circle cx="10" cy="10" r="5" fill="var(--ds-hibiscus)" /><rect x="24" y="2" width="8" height="8" rx="2" fill="var(--ds-mango)" transform="rotate(20 28 6)" /><circle cx="44" cy="18" r="6" fill="var(--ds-sun)" /><path d="M6 34l10-8 6 10z" fill="var(--ds-lagoon)" /></svg>
          <span class="mt-auto text-[1.375rem] font-extrabold tracking-[-0.02em]">Celebrating</span>
          <span class="text-sm text-ds-ink-muted">Birthdays, love, big wins</span>
        </button>
      </div>

      <TellMe class="mt-7" :together="together" />
    </section>

    <section id="occasions" ref="tabsSection" class="mx-auto mt-9 max-w-5xl scroll-mt-16" aria-labelledby="occasions-heading">
      <h2 id="occasions-heading" ref="occasionsHeading" tabindex="-1" class="px-4" :class="together ? 'font-heading text-[1.375rem] font-extrabold tracking-[-0.02em]' : 'text-sm font-semibold text-ds-ink-muted'">
        {{ together ? 'Pick an occasion' : 'Or pick an occasion' }}
      </h2>
      <p v-if="together" class="mt-1 px-4 text-base">
        Pick one that's open and I'll lay out a day. Then you send it to your friends, and they vote.
      </p>
      <TransitionGroup
        ref="tablist"
        tag="div"
        name="tab-move"
        role="tablist"
        aria-label="Kinds of occasion"
        class="tabs"
        @keydown="onTabKey"
      >
        <button
          v-for="g in orderedGroups"
          :id="`tab-${g.mood}`"
          :key="g.mood"
          type="button"
          role="tab"
          class="tab"
          :class="{ 'is-active': active === g.mood }"
          :style="{ '--tab-color': g.color }"
          :aria-selected="active === g.mood"
          :aria-controls="`panel-${g.mood}`"
          :tabindex="active === g.mood ? 0 : -1"
          @click="selectTab(g.mood)"
        >
          <span class="tab-dot" aria-hidden="true" />
          {{ g.title }}
          <span class="tab-count">{{ g.items.length }}</span>
        </button>
      </TransitionGroup>
      <template v-for="g in groups" :key="g.mood">
        <Transition name="panel">
          <div
            v-show="active === g.mood"
            :id="`panel-${g.mood}`"
            role="tabpanel"
            :aria-labelledby="`tab-${g.mood}`"
            class="mt-3 px-4"
          >
            <ul class="rail">
              <li v-for="t in g.items" :key="t.slug" class="rail-item relative">
                <OccasionPostcard :slug="t.slug" :name="t.name" :tagline="t.tagline" :status="t.status" :tokens="t.tokens" :together="together" />
                <SaveHeart kind="occasion" :slug="t.slug" :name="t.name" class="absolute right-1 top-1" />
              </li>
              <!-- Make it yours (#111): an empty day in this row's mood -->
              <li class="rail-item">
                <MakeItYours :mood="g.mood" :together="together" />
              </li>
            </ul>
          </div>
        </Transition>
      </template>
    </section>

    <section v-if="nearYou.length" class="mt-14" aria-labelledby="exp-heading">
      <div class="mx-auto flex max-w-5xl flex-col gap-1 px-4 sm:flex-row sm:items-baseline sm:justify-between">
        <h2 id="exp-heading" ref="nearHeading" tabindex="-1" class="font-heading text-xl font-bold tracking-[-0.01em]">
          {{ nearTitle }}
        </h2>
        <div class="flex flex-wrap gap-2">
        <button type="button" class="near-chip" aria-haspopup="dialog" @click="nearOpen = true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></svg>
          {{ journey }}
        </button>
        <button v-if="to" type="button" class="near-chip" data-drop-to @click="dropTo">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          <span><span class="sr-only">Show everywhere, not only near </span>{{ to.name }}</span>
        </button>
        </div>
        <p v-if="!config.bookingOpen" class="text-sm text-ds-ink-muted">
          Booking opens in {{ config.bookingOpensText }}
        </p>
      </div>
      <!-- Four across on laptops, a swipe row on phones, no browser scrollbar (#225) -->
      <CardRail ref="nearRail" :label="to ? `Experiences near ${to.name}` : 'Experiences near you'" :count="nearYou.length" class="mx-auto mt-4 max-w-5xl">
        <li v-for="e in nearYou" :key="e.slug" class="relative">
          <NuxtLink :to="`/experiences/${e.slug}`" class="group block rounded-ds-l">
            <div class="relative h-44 overflow-hidden rounded-ds-l bg-ds-calm">
              <!-- Photo when the product has one (#193); otherwise the lake and the sun -->
              <ProductPhoto :photo="e.photo" sizes="16rem" decorative>
                <div aria-hidden="true">
                  <svg class="absolute inset-x-0 bottom-0 w-full" height="70" viewBox="0 0 256 70" preserveAspectRatio="none"><path d="M0 30c32 0 32-10 64-10s32 10 64 10 32-10 64-10 32 10 64 10v40H0z" fill="var(--ds-lagoon)" opacity=".85" /><path d="M0 48c32 0 32-8 64-8s32 8 64 8 32-8 64-8 32 8 64 8v22H0z" fill="var(--ds-lagoon-deep)" /></svg>
                  <svg class="absolute right-6 top-6" width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" fill="var(--ds-sun)" /></svg>
                </div>
              </ProductPhoto>
            </div>
            <p class="mt-3 font-bold group-hover:underline">
              {{ e.name }}
            </p>
            <p class="text-sm text-ds-ink-muted">
              {{ e.partnerName }}<template v-if="hours(e.durationMinutes)">, {{ hours(e.durationMinutes) }}</template><RatedMark v-if="e.rating" :rating="e.rating" class="ml-2 text-ds-ink" />
            </p>
            <p v-if="lineOf(e)" class="text-sm font-bold">{{ lineOf(e) }}</p>
            <p v-if="priceLine(e)" class="mt-1 text-sm">
              <span class="font-bold">{{ priceLine(e) }}</span><span v-if="about(e.guestPricePesewas)" class="text-ds-ink-muted"> ({{ about(e.guestPricePesewas) }})</span>
            </p>
          </NuxtLink>
          <SaveHeart :slug="e.slug" :name="e.name" class="absolute right-1 top-1" />
        </li>
      </CardRail>
    </section>

    <p v-if="from || to" class="mx-auto mt-3 max-w-5xl px-4 text-[0.8125rem] text-ds-ink-muted">
      Travel times are my estimate by road on an ordinary day<template v-if="from && leavesAccra(from, plannerRules.road.accraKm)">; Friday evenings out of Accra can take an hour more</template>.
      <NuxtLink v-if="from?.slug" :to="`/near/${from.slug}`" class="font-bold text-ds-ink underline">Everything by travel time from {{ from.name }}</NuxtLink>
      <template v-if="from?.slug === 'kotoka-airport'"> Landing at Kotoka? {{ hasPickup ? 'When you plan, I\'ll put your airport pick-up first.' : 'Use Ask a person at the top to arrange a pick-up.' }}</template>
    </p>
    <LazyNearYouSheet v-if="nearOpen" :from="from" :to="to" :items="onTheRoad" :road="plannerRules.road" :places="plannerRules.places" @chose="setFrom" @to="setTo" @forget="forget" @close="nearOpen = false" />

    <MakeItANight v-if="stayCards.length" :stay="stayCards[0]!" :more="stayCards.length - 1" :near="staysThere.length ? to : null" class="mx-auto mt-12 max-w-5xl px-4" />

    <section class="mx-auto mt-12 max-w-5xl px-4" aria-labelledby="friends-heading">
      <!-- A shared plan starts from a plan (D160), so the box goes to the occasions and carries the wish along (#1131) -->
      <NuxtLink to="/?together=1#occasions" class="friends flex items-center gap-4 rounded-ds-xl bg-ds-ink p-5 text-white sm:max-w-xl" @click="toOccasions">
        <span class="flex shrink-0" aria-hidden="true">
          <span class="size-9 rounded-full border-2 border-ds-ink bg-ds-sun" />
          <span class="-ml-2.5 size-9 rounded-full border-2 border-ds-ink bg-ds-hibiscus" />
          <span class="-ml-2.5 size-9 rounded-full border-2 border-ds-ink bg-ds-lagoon" />
        </span>
        <div class="min-w-0 flex-1">
          <h2 id="friends-heading" class="font-bold">
            Going with friends?
          </h2>
          <span class="mt-0.5 block text-sm text-white">
            Plan it together, vote on the stops, and each pay your own share.
          </span>
        </div>
        <span class="sr-only">Pick an occasion to start.</span>
        <svg class="shrink-0" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
      </NuxtLink>
    </section>

    <HowItWorks />
  </div>
</template>

<style scoped>
.friends { text-decoration: none; }
.friends:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 3px; }
.answer {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  height: 168px;
  padding: 14px;
  text-align: left;
  color: var(--ds-ink);
  border: 2px solid transparent;
  border-radius: var(--ds-radius-xl);
  transition: transform 200ms ease, border-color 200ms ease, background-color 400ms ease;
}
.answer:hover { transform: rotate(0deg) translateY(-2px); }
.answer.is-on { border-color: var(--ds-ink); background: var(--ds-surface-raised); transform: rotate(0deg); }
/* Occasion tabs: pressable buttons; the active one looks pressed in its group's colour */
.tabs {
  display: flex;
  gap: 10px;
  margin-top: 10px;
  padding: 4px 1rem 8px;
  overflow-x: auto;
  scrollbar-width: none;
}
.tabs::-webkit-scrollbar { display: none; }
.tab {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 8px;
  height: 46px;
  padding: 0 8px 0 16px;
  border: 1px solid var(--ds-line);
  border-radius: var(--ds-radius-pill);
  white-space: nowrap;
  font-size: 0.9375rem;
  font-weight: 700;
  letter-spacing: -0.005em;
  color: var(--ds-ink);
  background: linear-gradient(180deg, #fff 0%, var(--ds-surface-muted) 100%);
  box-shadow: 0 1px 0 rgb(255 255 255 / 0.9) inset, 0 2px 4px rgb(34 34 34 / 0.08), 0 1px 1px rgb(34 34 34 / 0.06);
  transition: background 450ms ease, color 450ms ease, box-shadow 450ms ease, border-color 450ms ease, transform 150ms ease;
}
.tab:hover { border-color: var(--ds-line-strong); }
.tab:active { transform: scale(0.97); }
.tab.is-active {
  color: #fff;
  border-color: transparent;
  background: var(--tab-color);
  box-shadow: inset 0 2px 6px rgb(0 0 0 / 0.32), inset 0 -1px 0 rgb(255 255 255 / 0.14), 0 1px 0 rgb(255 255 255 / 0.6);
}
.tab-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--tab-color); transition: background 450ms ease; }
.tab.is-active .tab-dot { background: #fff; }
.tab-count {
  display: inline-grid;
  place-items: center;
  min-width: 26px;
  height: 26px;
  padding: 0 7px;
  border-radius: var(--ds-radius-pill);
  background: rgb(34 34 34 / 0.06);
  font-size: 0.8125rem;
  font-weight: 700;
}
.tab.is-active .tab-count { background: rgb(255 255 255 / 0.2); }
/* Gentle: tabs glide to their new places; the new row fades up; the old one leaves at once */
.tab-move-move { transition: transform 550ms cubic-bezier(0.22, 0.61, 0.36, 1); }
.panel-enter-active { transition: opacity 380ms ease-out, transform 380ms ease-out; }
.panel-enter-from { opacity: 0; transform: translateY(6px); }
.panel-leave-active { display: none; }

/* One card per row on phones, the next peeking in; a grid from tablets up */
.rail {
  display: flex;
  gap: 12px;
  margin: 0 -1rem;
  padding: 0 1rem 4px;
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  scroll-padding: 0 1rem;
  scrollbar-width: none;
}
.rail::-webkit-scrollbar { display: none; }
.rail-item { flex: 0 0 78%; scroll-snap-align: start; }
@media (min-width: 640px) {
  .rail { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: 0; padding: 0; overflow: visible; }
  .rail-item { flex: none; }
}
@media (min-width: 1024px) {
  .rail { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
@media (prefers-reduced-motion: reduce) {
  .tab, .tab-dot, .tab-move-move, .panel-enter-active { transition: none; }
  .tab:active { transform: none; }
  .answer, .answer:hover, .answer.is-on { transition: none; transform: none; }
}
.near-chip { display: inline-flex; align-items: center; gap: 0.375rem; min-height: 44px; padding: 0 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-size: 0.875rem; font-weight: 700; color: var(--ds-ink); align-self: flex-start; }
.near-chip:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
