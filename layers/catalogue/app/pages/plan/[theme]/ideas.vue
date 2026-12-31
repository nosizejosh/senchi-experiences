<script setup lang="ts">
/**
 * Keep or skip (#111, D40): build your own day from a deck of ideas. Swipe
 * right or tap the heart to keep, swipe left or tap the cross to skip,
 * "Tell me more" turns the card over. The same ideas are a plain list one
 * tap away (keyboards, screen readers, scanning). What's kept goes to the
 * planner (`planLink`), which lays it out against the sky; the total comes
 * only from the quote engine (D39). Decisions are saved on the phone.
 * Solo for now; friends on the same deck come with group trips (D31).
 * docs/code/27-planner.md
 */
import { companyToken, forgetCompanyLink } from '../../../../../booking/shared/utils/companyLink'
import type { GuestTaxes } from '../../../../shared/utils/tax'
import type { DeckBundleStop, DeckCard, DeckOption, DeckState } from '../../../../shared/utils/deck'

definePageMeta({ layout: 'guest', auth: false })

interface ThemePage {
  slug: string
  name: string
  status: 'bookable' | 'interest'
  groupSize: { min: number, max: number } | null
  /** The weekday its plans start on, 0 Sunday to 6 Saturday (#679) */
  startDay: number
  bundle: DeckBundleStop[]
  tokens: ThemeTokens
  content: { tagline?: string, nights?: number }
}
interface QuoteResponse extends Quote { theme: string, currency: 'GHS', /** The taxes in the total, as guests may see them (#549, D215) */ taxes?: GuestTaxes | null }

const route = useRoute()
const slug = computed(() => occasionAt(String(route.params.theme)))
/** Build your own (#111): ideas for an own day, kept apart from the occasion's own deck and plan */
const ownMood = readOwn(route.query.own)
const key = computed(() => ownMood ? `${slug.value}:own` : slug.value)
/** Home's "Going with friends?" (#1131) goes along to the plan */
const together = route.query.together === '1' ? 'together=1' : ''
const myPlan = computed(() => ownMood ? `${ownLink(slug.value, ownMood)}${together && `&${together}`}` : `${planPath(slug.value)}${together && `?${together}`}`)
const appName = useSiteBrand().name

/* With System → Planner's deck size (#661, D275), in one wait */
const [{ data: theme, error }, plannerRules] = await Promise.all([useFetch<ThemePage>(() => `/api/themes/${slug.value}`), usePlannerRules()])
if (error.value || !theme.value) throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })
const t = computed(() => theme.value!)
useThemeSkin(computed(() => theme.value ? { slug: theme.value.slug, tokens: theme.value.tokens } : null))
const bookable = computed(() => t.value.status === 'bookable' && t.value.bundle.length > 0)
/** The footer ends above the bar at the bottom (#841) */
const dock = ref<HTMLElement | null>(null)
useDockSpace(dock, { guess: '6rem', on: () => bookable.value })
// Only what a card shows, and no stays the occasion doesn't have: a smaller page to load (#111)
const own = new Set(t.value.bundle.map(b => b.product))
const { data: options } = await useFetch('/api/experiences', {
  default: () => [] as DeckOption[],
  transform: (list: DeckOption[]): DeckOption[] => list
    .filter(o => o.kind !== 'stay_night' || own.has(o.slug))
    .map(o => ({ slug: o.slug, name: o.name, kind: o.kind, partnerName: o.partnerName, guestPricePesewas: o.guestPricePesewas, ...(o.priceFrom ? { priceFrom: true } : {}), priceBasis: o.priceBasis, durationMinutes: o.durationMinutes, maxGuests: o.maxGuests ?? null, bookingMode: o.bookingMode, included: o.included ?? [], excluded: o.excluded ?? [], photo: o.photo ?? null, ...(o.rating ? { rating: o.rating } : {}) }))
})

const cards = computed<DeckCard[]>(() => buildDeck({ bundle: t.value.bundle, options: options.value ?? [], max: plannerRules.value.deck.deckMax }))
const state = ref<DeckState>({ kept: [], skipped: [] })
const left = computed(() => undecided(cards.value, state.value))
const top = computed(() => left.value[0] ?? null)
const keptCards = computed(() => cards.value.filter(c => state.value.kept.includes(c.slug)))
const decidedCount = computed(() => cards.value.length - left.value.length)

/* When and how many: from the plan saved on this phone, else the occasion's own day (System → Themes, #679) for two */
const minGuests = computed(() => t.value.groupSize?.min ?? 1)
/** More on an approved organiser's phone (#892, D418) */
const { largest: maxGuests } = useLargestGroup(() => t.value.groupSize?.max ?? 50)
const date = ref(defaultStartDate(t.value.startDay, new Date().toISOString().slice(0, 10)))
const guests = ref(Math.min(Math.max(2, minGuests.value), maxGuests.value))
const nights = ref(Math.min(Math.max(Math.round(t.value.content.nights ?? 1), 1), 14))
const setGuests = (n: number) => { guests.value = Math.min(Math.max(n, minGuests.value), maxGuests.value) }
const niceDate = computed(() => formatDate(new Date(`${date.value}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }))

/* Saved on the phone */
const store = usePlanStore()
const ready = ref(false)
onMounted(async () => {
  const [saved, plan] = await Promise.all([store.loadDeck(key.value), store.load(key.value)])
  state.value = cleanDeckState(saved as Partial<DeckState> | null, cards.value)
  if (plan && plan.date > new Date().toISOString().slice(0, 10)) {
    date.value = plan.date
    setGuests(plan.guests)
    if (typeof plan.nights === 'number') nights.value = Math.min(Math.max(plan.nights, 1), 14)
  }
  ready.value = true
  // The phone's Less motion, or the guest's own in Data and motion (#113)
  reduce.value = lessMotionNow()
})
watch(state, (s) => { if (ready.value) store.saveDeck(key.value, s) }, { deep: true })

/* Deciding, with undo and words for screen readers */
const said = ref('')
const history = ref<DeckState[]>([])
function commit(next: DeckState, message: string) {
  history.value = [...history.value.slice(-19), state.value]
  state.value = next
  said.value = message
}
function decideTop(keep: boolean) {
  const c = top.value
  if (!c) return
  const remaining = left.value.length - 1
  commit(decide(state.value, c.slug, keep), `${keep ? 'Kept' : 'Skipped'} ${midSentence(c.name)}. ${remaining ? `${remaining} more to go.` : 'That was the last idea.'}`)
  flipped.value = false
}
function toggle(c: DeckCard) {
  const kept = state.value.kept.includes(c.slug)
  commit(kept ? undecide(state.value, c.slug) : decide(state.value, c.slug, true), kept ? `Took ${midSentence(c.name)} out.` : `Kept ${midSentence(c.name)}.`)
}
function undo() {
  const last = history.value.at(-1)
  if (!last) return
  history.value = history.value.slice(0, -1)
  state.value = last
  said.value = 'Put back as it was.'
}
function againSkipped() {
  commit({ kept: state.value.kept, skipped: [] }, `The ${state.value.skipped.length} you skipped are back in the deck.`)
}

/* The card: drag it, or use the buttons; "Tell me more" turns it over */
const flipped = ref(false)
const reduce = ref(false)
const dx = ref(0)
const flying = ref<'left' | 'right' | null>(null)
let start: { x: number, y: number, id: number, width: number } | null = null
let horizontal = false
function onDown(e: PointerEvent) {
  if (flying.value || (e.target as HTMLElement).closest('button, a')) return
  start = { x: e.clientX, y: e.clientY, id: e.pointerId, width: (e.currentTarget as HTMLElement).offsetWidth }
  horizontal = false
}
function onMove(e: PointerEvent) {
  if (!start || e.pointerId !== start.id) return
  const x = e.clientX - start.x
  const y = e.clientY - start.y
  if (!horizontal) {
    if (Math.abs(y) > 10 && Math.abs(y) > Math.abs(x)) { start = null; return }
    if (Math.abs(x) < 8) return
    horizontal = true
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  dx.value = x
}
function onUp() {
  if (!start) return
  const far = Math.abs(dx.value) > start.width * 0.28
  start = null
  if (far) fly(dx.value > 0)
  else dx.value = 0
}
const buzz = useBuzz()
function fly(keep: boolean) {
  if (!top.value || flying.value) return
  // A tiny buzz for each decision where the phone allows it (#113)
  buzz('keep')
  if (reduce.value) {
    dx.value = 0
    decideTop(keep)
    return
  }
  flying.value = keep ? 'right' : 'left'
  setTimeout(() => {
    flying.value = null
    dx.value = 0
    decideTop(keep)
  }, 220)
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'ArrowRight') { e.preventDefault(); fly(true) }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); fly(false) }
}
const cardStyle = computed(() => {
  if (flying.value) return undefined
  return dx.value ? { transform: `translateX(${dx.value}px) rotate(${dx.value / 18}deg)`, transition: 'none' } : undefined
})
/** How sure the drag looks: the Keep or Skip stamp fades in */
const lean = computed(() => Math.max(-1, Math.min(1, dx.value / 120)))

const listView = ref(false)
const kindGroups = computed(() => KIND_ORDER.map(k => ({ kind: k, word: KIND_WORD[k], items: cards.value.filter(c => (c.kind ?? 'experience') === k) })).filter(g => g.items.length))

/* Words on a card */
// Through a company's booking link, its agreed prices, as the total below has (#641, D285); an agreed price is one figure, so no "from" (#209)
const agreed = useCompanyPrices(date, ready)
const priceWords = (c: DeckCard) => {
  const price = agreed.priceOf(c.slug, c.guestPricePesewas)
  const words = unitPriceWords(agreed.isAgreed(c.slug) ? { guestPricePesewas: price, priceBasis: c.priceBasis } : c)
  return words ? words + (agreed.isAgreed(c.slug) ? ' (your company\'s price)' : '') : 'Price to confirm'
}
const byLine = (c: DeckCard) => [c.partnerName ?? 'Partner to confirm', durationWords(c.durationMinutes)].filter(Boolean).join(', ')

/* The total for what's kept: only from the quote engine */
const quote = ref<QuoteResponse | null>(null)
// What the total includes (#568, D215), under it while a tax is on
const included = computed(() => taxesIncluded(quote.value?.taxes))
const pricing = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
const keptStay = computed(() => keptCards.value.some(c => c.kind === 'stay_night'))
watch([() => state.value.kept.join(), guests, date, ready], () => {
  if (!ready.value) return
  clearTimeout(timer)
  if (!keptCards.value.length || !bookable.value) {
    quote.value = null
    return
  }
  timer = setTimeout(async () => {
    pricing.value = true
    try {
      // A company's booking link (#585, D256): the same prices the planner will show
      const company = companyToken()
      quote.value = await $fetch<QuoteResponse>('/api/plan/quote', { method: 'POST', body: { theme: slug.value, date: date.value, guests: guests.value, stops: keptCards.value.map(c => c.slug), ...(keptStay.value ? { nights: nights.value } : {}), ...(company ? { company } : {}) } })
    }
    catch (e) {
      // The company's link has ended (#585, D256): forget it and price the day as anyone's
      if (((e as { data?: { data?: { companyLink?: string } } }).data?.data?.companyLink) === 'ended') {
        forgetCompanyLink()
        try {
          quote.value = await $fetch<QuoteResponse>('/api/plan/quote', { method: 'POST', body: { theme: slug.value, date: date.value, guests: guests.value, stops: keptCards.value.map(c => c.slug), ...(keptStay.value ? { nights: nights.value } : {}) } })
          return
        }
        catch { /* priced below as unknown */ }
      }
      quote.value = null
    }
    finally {
      pricing.value = false
    }
  }, 250)
})
const toConfirm = computed(() => quote.value ? quote.value.lines.filter(l => l.amountPesewas == null).length : 0)
const toPlan = computed(() => {
  const link = planLink(slug.value, cards.value, state.value, { date: date.value, guests: guests.value, nights: keptStay.value ? nights.value : undefined })
  return `${link}${ownMood ? `&own=${ownMood}` : ''}${together && `&${together}`}`
})

useSeoMeta({ title: () => `Build your own ${occasionNoun(ownMood ? ownTitle(ownMood) : t.value.name)} · ${appName}`, robots: 'noindex', description: () => `Keep or skip ideas for ${anOccasion(t.value.name)}, then see your day.` })
useHead({ titleTemplate: null })
</script>

<template>
  <div v-if="theme" class="mx-auto max-w-xl px-4 pb-6 font-sans">
    <div class="flex items-center justify-between gap-3 pt-4 text-sm">
      <NuxtLink :to="myPlan" class="font-semibold hover:underline">Back to my plan</NuxtLink>
      <span class="who">
        For
        <button type="button" class="step" :disabled="guests <= minGuests" :aria-label="`One fewer: ${guests - 1}`" @click="setGuests(guests - 1)">−</button>
        <span class="font-bold tabular-nums" aria-live="polite">{{ guests }}</span>
        <button type="button" class="step" :disabled="guests >= maxGuests" :aria-label="`One more: ${guests + 1}`" @click="setGuests(guests + 1)">+</button>
        on {{ niceDate }}
      </span>
    </div>

    <template v-if="!bookable">
      <h1 class="mt-6 font-heading text-3xl font-extrabold">{{ t.name }}</h1>
      <p class="mt-3">I can't plan this one yet. <NuxtLink :to="occasionPath(t.slug)" class="font-semibold text-theme-accent underline">Join the list</NuxtLink> and I'll tell you when it opens.</p>
    </template>

    <template v-else>
      <p class="mt-4 text-sm font-bold text-theme-accent">{{ ownMood ? ownTitle(ownMood) : t.name }}</p>
      <h1 class="font-heading text-2xl font-extrabold leading-tight tracking-[-0.02em] sm:text-3xl">Keep what you love</h1>
      <p class="mt-1 text-sm text-theme-muted">
        <template v-if="listView">Tap Keep on what you love, or <button type="button" class="font-semibold text-theme-ink underline underline-offset-2" @click="listView = false">go back to the cards</button>.</template>
        <template v-else>Swipe right to keep, left to skip, or <button type="button" class="font-semibold text-theme-ink underline underline-offset-2" @click="listView = true">see them all as a list</button>.</template>
      </p>

      <p class="sr-only" aria-live="polite">{{ said }}</p>

      <!-- The deck -->
      <section v-if="!listView" class="mt-4" aria-label="Ideas, one at a time">
        <div class="deck">
          <template v-if="top">
            <div v-if="left.length > 2" class="shell is-third" aria-hidden="true" />
            <div v-if="left[1]" class="shell is-second" aria-hidden="true">
              <div class="face">
                <div class="photo"><ProductPhoto :photo="left[1].photo" sizes="(min-width: 640px) 34rem, 100vw" decorative><div class="photo-fallback" /></ProductPhoto></div>
                <div class="body"><p class="kind">{{ KIND_WORD[left[1].kind ?? 'experience'] }}</p><p class="name">{{ left[1].name }}</p></div>
              </div>
            </div>
            <article
              :key="top.slug"
              class="top"
              :class="{ 'is-flipped': flipped, 'fly-left': flying === 'left', 'fly-right': flying === 'right', 'no-motion': reduce }"
              :style="cardStyle"
              tabindex="0"
              :aria-label="`${top.name}. ${decidedCount + 1} of ${cards.length}. Right arrow keeps it, left arrow skips it.`"
              @pointerdown="onDown"
              @pointermove="onMove"
              @pointerup="onUp"
              @pointercancel="onUp"
              @keydown="onKey"
            >
              <div class="face front" :aria-hidden="flipped">
                <div class="photo">
                  <ProductPhoto :photo="top.photo" sizes="(min-width: 640px) 34rem, 100vw" decorative eager><div class="photo-fallback" /></ProductPhoto>
                  <span v-if="top.fromOccasion" class="tag">In my {{ occasionNoun(t.name) }} plan</span>
                  <span class="stamp is-keep" :style="{ opacity: Math.max(0, lean) }" aria-hidden="true">Keep</span>
                  <span class="stamp is-skip" :style="{ opacity: Math.max(0, -lean) }" aria-hidden="true">Skip</span>
                </div>
                <div class="body">
                  <p class="kind">{{ KIND_WORD[top.kind ?? 'experience'] }}</p>
                  <h2 class="name">{{ top.name }}</h2>
                  <p class="by">{{ byLine(top) }}<RatedMark v-if="top.rating" :rating="top.rating" class="ml-2" /></p>
                  <p class="price">{{ priceWords(top) }}</p>
                  <p class="note">{{ confirmWords(top) }}</p>
                </div>
              </div>
              <div class="face back" :aria-hidden="!flipped">
                <div class="body">
                  <p class="kind">{{ KIND_WORD[top.kind ?? 'experience'] }}</p>
                  <h2 class="name">{{ top.name }}</h2>
                  <p class="by">{{ byLine(top) }}<RatedMark v-if="top.rating" :rating="top.rating" class="ml-2" /></p>
                  <template v-if="top.included.length">
                    <h3 class="mt-4 text-sm font-bold">What's in it</h3>
                    <ul class="facts"><li v-for="x in top.included" :key="x">{{ x }}</li></ul>
                  </template>
                  <template v-if="top.excluded.length">
                    <h3 class="mt-3 text-sm font-bold">Not included</h3>
                    <ul class="facts is-out"><li v-for="x in top.excluded" :key="x">{{ x }}</li></ul>
                  </template>
                  <p class="price">{{ priceWords(top) }}</p>
                  <p v-if="top.maxGuests" class="mt-2 text-sm">Up to {{ top.maxGuests }} people.</p>
                  <p v-if="!top.included.length && !top.excluded.length" class="mt-3 text-sm">That's all I have on it for now. Ask a person on WhatsApp if you want to know more.</p>
                  <p class="note">{{ confirmWords(top) }}</p>
                  <NuxtLink v-if="top.published" :to="`/experiences/${top.slug}`" class="mt-3 inline-block text-sm font-semibold text-theme-accent underline" :tabindex="flipped ? 0 : -1">See its page</NuxtLink>
                </div>
              </div>
            </article>
          </template>

          <div v-else class="done">
            <p class="font-heading text-2xl font-extrabold">That's every idea.</p>
            <p class="mt-2">You kept {{ state.kept.length }} of {{ cards.length }}.<template v-if="state.kept.length"> See them laid out against the day, then shape it.</template></p>
            <div class="mt-4 flex flex-wrap gap-2">
              <NuxtLink v-if="state.kept.length" :to="toPlan" class="btn is-main">See my day</NuxtLink>
              <button v-if="state.skipped.length" type="button" class="btn" @click="againSkipped">Look at the {{ state.skipped.length }} I skipped</button>
            </div>
          </div>
        </div>

        <div v-if="top" class="actions">
          <button type="button" class="round" :aria-label="`Skip ${top.name}`" @click="fly(false)">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
          <button type="button" class="more" :aria-expanded="flipped" @click="flipped = !flipped">{{ flipped ? 'Back to the photo' : 'Tell me more' }}</button>
          <button type="button" class="round is-keep" :aria-label="`Keep ${top.name}`" @click="fly(true)">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 21s-8-5.2-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.8-8 11-8 11z" /></svg>
          </button>
        </div>
      </section>

      <!-- The same ideas as a list -->
      <section v-else class="mt-5" aria-label="All the ideas">
        <div v-for="g in kindGroups" :key="g.kind" class="mt-5 first:mt-0">
          <h2 class="text-lg font-extrabold">{{ g.word }}</h2>
          <ul class="mt-2 flex flex-col gap-2">
            <li v-for="c in g.items" :key="c.slug" class="row">
              <div class="min-w-0">
                <p class="font-bold">{{ c.name }}</p>
                <p class="text-sm text-theme-muted">{{ byLine(c) }}. {{ priceWords(c) }}<RatedMark v-if="c.rating" :rating="c.rating" class="ml-2 text-theme-ink" /></p>
              </div>
              <button type="button" class="pick" :aria-pressed="state.kept.includes(c.slug)" :aria-label="`${state.kept.includes(c.slug) ? 'Kept' : 'Keep'} ${c.name}`" @click="toggle(c)">{{ state.kept.includes(c.slug) ? 'Kept' : 'Keep' }}</button>
            </li>
          </ul>
        </div>
      </section>

      <p v-if="(!listView && top) || history.length" class="mt-3 text-center text-sm text-theme-muted">
        <template v-if="!listView && top">{{ decidedCount + 1 }} of {{ cards.length }} ideas</template>
        <template v-if="history.length"><template v-if="!listView && top"> · </template><button type="button" class="font-semibold text-theme-ink underline underline-offset-2" @click="undo">Undo</button></template>
      </p>

      <!-- What's kept so far -->
      <div v-if="keptCards.length" class="mt-5">
        <h2 class="text-sm font-bold text-theme-muted">Kept so far</h2>
        <ul class="kept-row mt-2">
          <li v-for="c in keptCards" :key="c.slug" class="kept">
            <span>{{ c.name }}</span>
            <button type="button" class="kept-x" :aria-label="`Take ${c.name} out`" @click="toggle(c)">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </li>
        </ul>
      </div>
    </template>

    <!-- Turn what's kept into a day -->
    <div v-if="bookable" ref="dock" class="dock">
      <div class="mx-auto flex max-w-xl items-center justify-between gap-3 px-4">
        <div class="min-w-0">
          <template v-if="keptCards.length">
            <p class="text-[0.8125rem] text-theme-muted">{{ keptCards.length }} kept, for {{ guests }}<template v-if="toConfirm">, {{ toConfirm }} {{ toConfirm === 1 ? 'price' : 'prices' }} to confirm</template></p>
            <p class="text-lg font-extrabold">
              <template v-if="quote?.totalPesewas != null">{{ formatCedis(quote.totalPesewas) }}</template>
              <template v-else-if="quote">{{ formatCedis(quote.pricedTotalPesewas) || 'GH₵0' }} so far</template>
              <template v-else>{{ pricing ? 'Pricing…' : 'Turn these into my day' }}</template>
            </p>
            <p v-if="quote && included" class="text-[0.8125rem] text-theme-muted">Includes {{ included.pesewas != null ? `${formatCedis(included.pesewas)} in taxes and levies` : 'taxes and levies' }}</p>
          </template>
          <template v-else>
            <p class="font-bold">Keep an idea to start your day</p>
            <NuxtLink v-if="!ownMood" :to="myPlan" class="text-[0.8125rem] text-theme-muted underline">Or start from my plan</NuxtLink>
          </template>
        </div>
        <NuxtLink v-if="keptCards.length" :to="toPlan" class="btn is-main shrink-0">See my day</NuxtLink>
      </div>
    </div>
  </div>
</template>

<style scoped>
.who { display: inline-flex; align-items: center; gap: 0.375rem; color: var(--theme-muted); }
.step { display: inline-grid; place-items: center; width: 32px; height: 32px; border-radius: 50%; border: 1px solid var(--theme-border); background: var(--theme-bg); color: var(--theme-ink); font-weight: 700; }
.step:disabled { opacity: 0.4; }
.step:focus-visible { outline: 2px solid var(--theme-accent); outline-offset: 2px; }

.deck { position: relative; height: clamp(21rem, calc(100svh - 25.5rem), 30rem); }
.shell, .top { position: absolute; inset: 0; border-radius: 26px; background: var(--theme-bg); box-shadow: 0 6px 18px rgb(34 34 34 / 0.08); }
.shell { overflow: hidden; pointer-events: none; }
.shell.is-third { transform: rotate(4deg) scale(0.94); }
.shell.is-second { transform: rotate(-2.5deg) scale(0.97); }
.top { z-index: 2; touch-action: pan-y; user-select: none; cursor: grab; box-shadow: 0 10px 28px rgb(34 34 34 / 0.16); transition: transform 200ms ease-out; perspective: 1200px; }
.top:active { cursor: grabbing; }
.top:focus-visible { outline: 3px solid var(--theme-accent); outline-offset: 3px; }
.top.fly-right { transform: translateX(130%) rotate(16deg); }
.top.fly-left { transform: translateX(-130%) rotate(-16deg); }
/* Each side turns away and hides at the half-way point, so neither shows through the other */
.face { position: absolute; inset: 0; overflow: hidden; border-radius: inherit; background: var(--theme-bg); backface-visibility: hidden; transition: transform 350ms ease-out, visibility 0s linear 175ms; display: flex; flex-direction: column; }
.back { transform: rotateY(180deg); visibility: hidden; overflow-y: auto; }
.top.is-flipped .front { transform: rotateY(-180deg); visibility: hidden; }
.top.is-flipped .back { transform: rotateY(0); visibility: visible; }
.top.no-motion, .top.no-motion .face { transition: none; }
.photo { position: relative; flex: 1 1 auto; min-height: 7rem; overflow: hidden; background: var(--ds-surface-muted); }
.photo :deep(img) { position: absolute; inset: 0; }
.photo-fallback { position: absolute; inset: 0; background: linear-gradient(180deg, #cfe9f7 0%, #9fd3ee 60%, var(--ds-lagoon-deep) 100%); }
.tag { position: absolute; left: 0.875rem; top: 0.875rem; padding: 0.3rem 0.625rem; border-radius: 999px; background: var(--theme-bg); color: var(--theme-ink); font-size: 0.8125rem; font-weight: 700; }
.stamp { position: absolute; top: 1.25rem; padding: 0.25rem 0.75rem; border: 3px solid; border-radius: 10px; font-size: 1.375rem; font-weight: 800; text-transform: none; background: rgb(255 255 255 / 0.85); pointer-events: none; }
.stamp.is-keep { left: 1.25rem; color: #1e7b4a; transform: rotate(-12deg); }
.stamp.is-skip { right: 1.25rem; color: var(--ds-danger); transform: rotate(12deg); }
.body { flex: none; padding: 0.875rem 1.125rem 1rem; }
.kind { font-size: 0.8125rem; font-weight: 700; color: var(--theme-accent); }
.name { margin-top: 0.25rem; font-size: 1.375rem; font-weight: 800; line-height: 1.15; letter-spacing: -0.01em; }
.by { margin-top: 0.25rem; font-size: 0.9375rem; color: var(--theme-muted); }
.price { margin-top: 0.5rem; font-size: 1rem; font-weight: 700; }
.note { margin-top: 0.625rem; padding: 0.5rem 0.625rem; border-radius: 10px; background: var(--ds-surface-muted); font-size: 0.8125rem; line-height: 1.4; }
.facts { margin-top: 0.375rem; padding-left: 1.1rem; list-style: disc; font-size: 0.9375rem; line-height: 1.45; }
.facts.is-out { color: var(--theme-muted); }
.done { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; padding: 1.5rem; border-radius: 26px; border: 2px dashed var(--theme-border); }

.actions { display: flex; align-items: center; justify-content: center; gap: 1.25rem; margin-top: 1rem; }
.round { display: grid; place-items: center; width: 64px; height: 64px; border-radius: 50%; background: var(--theme-bg); color: var(--theme-muted); box-shadow: 0 4px 14px rgb(34 34 34 / 0.12); }
.round.is-keep { background: var(--theme-accent); color: var(--theme-accent-ink); }
.round:focus-visible, .more:focus-visible, .pick:focus-visible, .kept-x:focus-visible, .btn:focus-visible { outline: 2px solid var(--theme-accent); outline-offset: 2px; }
.more { min-height: 44px; padding: 0 0.5rem; font-size: 0.875rem; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }

.row { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.75rem 0.875rem; border: 1px solid var(--theme-border); border-radius: var(--ds-radius-l); background: var(--theme-bg); }
.pick { flex: none; min-width: 4.75rem; min-height: 44px; padding: 0 0.875rem; border-radius: 12px; border: 1px solid var(--theme-border); font-weight: 700; }
.pick[aria-pressed="true"] { border-color: transparent; background: var(--theme-accent); color: var(--theme-accent-ink); }

.kept-row { display: flex; gap: 0.5rem; overflow-x: auto; padding-bottom: 0.25rem; scrollbar-width: none; }
.kept { flex: none; display: inline-flex; align-items: center; gap: 0.25rem; min-height: 40px; padding: 0 0.25rem 0 0.875rem; border-radius: 999px; background: var(--theme-bg); border: 1px solid var(--theme-border); font-size: 0.875rem; font-weight: 700; }
.kept-x { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 50%; color: var(--theme-muted); }

.dock { position: fixed; left: 0; right: 0; bottom: 0; z-index: 20; padding: 0.875rem 0 calc(1rem + env(safe-area-inset-bottom)); border-radius: 24px 24px 0 0; background: var(--theme-bg); box-shadow: 0 -4px 16px rgb(34 34 34 / 0.08); }
.btn { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 0 1rem; border-radius: 12px; border: 1px solid var(--theme-border); font-weight: 700; }
.btn.is-main { border-color: transparent; background: var(--theme-accent); color: var(--theme-accent-ink); }
@media (prefers-reduced-motion: reduce) { .top, .face { transition: none; } }
</style>
