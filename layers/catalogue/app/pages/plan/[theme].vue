<script setup lang="ts">
/**
 * The planner, first screen: the day against the sky (#111, D40). A
 * boarding pass holds the occasion, the date and the group; the day runs
 * down a sky from dawn to dusk with each stop at its suggested hour
 * (layoutDay), the drives, free time and the time home; a meter keeps the
 * total from the quote engine (POST /api/plan/quote, D39), which is the
 * only source of prices. Changes can be typed or said ("make it 6 people
 * on Sunday", parsePlanChange). The plan is saved on the phone
 * (usePlanStore). Next: shaping the day (drag, swap, fill a gap) and keep
 * or skip for building your own.
 */
definePageMeta({ layout: 'guest', auth: false })

interface Stop {
  product: string
  label: string
  booking?: string
  kind: StopKind | null
  partnerName: string | null
  partnerSlug: string | null
  guestPricePesewas: number | null
  priceBasis: string | null
  durationMinutes: number | null
}
interface ThemePage {
  slug: string
  name: string
  status: 'bookable' | 'interest'
  groupSize: { min: number, max: number } | null
  bundle: Stop[]
  tokens: ThemeTokens
  content: { tagline?: string }
}
interface QuoteResponse extends Quote { theme: string, currency: 'GHS' }

const route = useRoute()
const slug = computed(() => String(route.params.theme))
const config = useRuntimeConfig().public
const appName = config.appName || 'Senchi Experiences'

const { data: theme, error } = await useFetch<ThemePage>(() => `/api/themes/${slug.value}`)
if (error.value || !theme.value) throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })
const t = computed(() => theme.value!)
useThemeSkin(computed(() => theme.value ? { slug: theme.value.slug, tokens: theme.value.tokens } : null))
const bookable = computed(() => t.value.status === 'bookable' && t.value.bundle.length > 0)

/* The plan: when and how many */
const todayIso = () => new Date().toISOString().slice(0, 10)
function nextSaturday(): string {
  const d = new Date(`${todayIso()}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 3)
  while (d.getUTCDay() !== 6) d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}
const minGuests = computed(() => t.value.groupSize?.min ?? 1)
const maxGuests = computed(() => Math.min(t.value.groupSize?.max ?? 50, 200))
const date = ref(nextSaturday())
const guests = ref(Math.min(Math.max(2, minGuests.value), maxGuests.value))
const setGuests = (n: number) => { guests.value = Math.min(Math.max(n, minGuests.value), maxGuests.value) }
const niceDate = computed(() => new Date(`${date.value}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }))
const longDate = computed(() => new Date(`${date.value}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }))

/* Saved on the phone */
const store = usePlanStore()
const saved = ref(false)
onMounted(async () => {
  const p = await store.load(slug.value)
  if (p && p.date >= todayIso()) {
    date.value = p.date
    setGuests(p.guests)
  }
  ready.value = true
})
const ready = ref(false)

/* Prices: only ever from the quote engine */
const quote = ref<QuoteResponse | null>(null)
const pricing = ref(false)
const quoteError = ref<string | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined
async function requote() {
  if (!bookable.value) return
  pricing.value = true
  quoteError.value = null
  try {
    quote.value = await $fetch<QuoteResponse>('/api/plan/quote', { method: 'POST', body: { theme: slug.value, date: date.value, guests: guests.value } })
  }
  catch (e) {
    const err = e as { data?: { statusMessage?: string }, statusMessage?: string }
    quoteError.value = err.data?.statusMessage || err.statusMessage || 'I could not price the day just now. Check your connection and try again.'
  }
  finally {
    pricing.value = false
  }
}
watch([date, guests, ready], () => {
  if (!ready.value) return
  clearTimeout(timer)
  timer = setTimeout(() => {
    requote()
    store.save({ theme: slug.value, date: date.value, guests: guests.value }).then(() => { saved.value = true })
  }, 250)
})

const lineFor = (product: string) => quote.value?.lines.find(l => l.product === product) ?? null
const stopFor = (product: string) => t.value.bundle.find(s => s.product === product)
const day = computed(() => layoutDay(t.value.bundle.map(s => ({
  product: s.product,
  label: s.label,
  kind: s.kind,
  durationMinutes: s.durationMinutes,
  startTimes: lineFor(s.product)?.startTimes
}))))
const priced = computed(() => quote.value?.lines.filter(l => l.amountPesewas != null).length ?? 0)
const toConfirm = computed(() => (quote.value?.lines.length ?? 0) - priced.value)
const progress = computed(() => quote.value?.lines.length ? Math.round(priced.value / quote.value.lines.length * 100) : 0)
const hours = (m: number | null) => !m ? null : m % 60 === 0 ? `${m / 60} hours` : `${Math.floor(m / 60)} h ${m % 60} min`
const AVAILABILITY: Record<StopAvailability, { label: string, tone: string }> = {
  open: { label: 'Open that day', tone: 'ok' },
  on_request: { label: 'Partner confirms', tone: 'req' },
  closed: { label: 'Closed that day', tone: 'no' },
  full: { label: 'Full that day', tone: 'no' }
}

/* Talk or type a change */
const said = ref('')
const reply = ref<string | null>(null)
function applyChange(text: string) {
  const change = parsePlanChange(text, todayIso())
  const parts: string[] = []
  if (change.guests) {
    setGuests(change.guests)
    parts.push(guests.value === change.guests ? `${guests.value} people` : `${guests.value} people (this day takes ${minGuests.value} to ${maxGuests.value})`)
  }
  if (change.date) {
    if (change.date < todayIso()) parts.push('not a past date')
    else {
      date.value = change.date
      parts.push(longDate.value)
    }
  }
  reply.value = parts.length
    ? `Done: ${parts.join(', ')}. I've priced the day again.`
    : 'For now I can change the date and the group size. Try "make it 6 people on Sunday".'
  said.value = ''
}
const speech = useSpeech(text => applyChange(text))

useSeoMeta({ title: () => `Plan your ${t.value.name.toLowerCase()} · ${appName}`, robots: 'noindex' })
useHead({ titleTemplate: null })
</script>

<template>
  <div v-if="theme" class="mx-auto max-w-2xl px-4 pb-64 font-sans">
    <div class="flex items-center justify-between pt-4 text-sm">
      <NuxtLink :to="`/${t.slug}`" class="font-semibold hover:underline">Back to {{ t.name }}</NuxtLink>
      <span v-if="saved" class="text-theme-muted">Saved on this phone</span>
    </div>

    <template v-if="!bookable">
      <div class="pass mt-4">
        <div class="pass-main">
          <p class="text-xs font-semibold opacity-85">Coming soon</p>
          <h1 class="mt-1 font-heading text-2xl font-extrabold">{{ t.name }}</h1>
        </div>
      </div>
      <p class="mt-6">I can't plan this one yet. <NuxtLink :to="`/${t.slug}`" class="font-semibold text-theme-accent underline">Join the list</NuxtLink> and I'll tell you when it opens.</p>
    </template>

    <template v-else>
      <!-- Boarding pass: what, when, how many -->
      <section class="pass mt-4" aria-label="Your day">
        <div class="pass-main">
          <p class="text-xs font-semibold opacity-85">Your day out</p>
          <h1 class="mt-0.5 font-heading text-2xl font-extrabold leading-tight sm:text-3xl">{{ t.name }}</h1>
          <p v-if="t.content.tagline" class="mt-2 text-sm opacity-90">{{ t.content.tagline }}</p>
        </div>
        <div class="pass-stub">
          <label class="stub-field">
            <span class="stub-label">When</span>
            <span class="stub-value">{{ niceDate }}</span>
            <input v-model="date" type="date" :min="todayIso()" class="stub-date" aria-label="Choose the date">
          </label>
          <div class="stub-field">
            <span class="stub-label">Who</span>
            <span class="flex items-center gap-1.5">
              <button type="button" class="stub-step" :disabled="guests <= minGuests" aria-label="One fewer person" @click="setGuests(guests - 1)">−</button>
              <span class="stub-value tabular-nums" aria-live="polite">{{ guests }}</span>
              <button type="button" class="stub-step" :disabled="guests >= maxGuests" aria-label="One more person" @click="setGuests(guests + 1)">+</button>
            </span>
          </div>
        </div>
      </section>

      <p v-if="quote && !quote.bookable" class="mt-4 rounded-ds-l bg-ds-surface-tint p-3 text-sm font-semibold" role="status">
        Some stops are closed or full on {{ longDate }}. Try another day.
      </p>
      <p v-if="quoteError" class="mt-4 rounded-ds-l bg-ds-surface-muted p-3 text-sm" role="status">{{ quoteError }}</p>

      <!-- The day against the sky -->
      <section class="sky-wrap mt-6" :aria-label="`Your day, ${longDate}`">
        <div class="sky" aria-hidden="true" />
        <ol class="relative">
          <li v-for="(item, i) in day" :key="i" class="row">
            <span class="hour">{{ item.type === 'stop' ? item.start : item.type === 'end' ? item.at : item.type === 'gap' ? item.start : '' }}</span>
            <template v-if="item.type === 'stop'">
              <span class="node" aria-hidden="true" />
              <div class="card" :class="{ 'is-addon': item.kind === 'add_on' }">
                <p class="font-bold">{{ item.label }}</p>
                <p class="mt-0.5 text-[0.8125rem] text-theme-muted">
                  <template v-if="stopFor(item.product)?.partnerName">{{ stopFor(item.product)!.partnerName }}</template>
                  <template v-if="stopFor(item.product)?.partnerName && hours(stopFor(item.product)!.durationMinutes)">, </template>
                  <template v-if="hours(stopFor(item.product)?.durationMinutes ?? null)">{{ hours(stopFor(item.product)!.durationMinutes) }}</template>
                  <template v-if="!stopFor(item.product)?.partnerName && lineFor(item.product)?.note">{{ lineFor(item.product)!.note }}</template>
                </p>
                <div class="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <template v-if="lineFor(item.product)?.amountPesewas != null">
                    <b>{{ formatCedis(lineFor(item.product)!.amountPesewas) }}</b>
                    <span v-if="lineFor(item.product)!.units && lineFor(item.product)!.units! > 1" class="text-xs text-theme-muted">{{ lineFor(item.product)!.unitLabel }} × {{ formatCedis(lineFor(item.product)!.unitPricePesewas) }}</span>
                  </template>
                  <span v-else-if="lineFor(item.product)" class="pill tbc">Price to confirm</span>
                  <span v-else-if="pricing" class="text-xs text-theme-muted">Pricing…</span>
                  <span v-if="lineFor(item.product) && (lineFor(item.product)!.amountPesewas != null || lineFor(item.product)!.availability === 'closed' || lineFor(item.product)!.availability === 'full')" class="pill" :class="AVAILABILITY[lineFor(item.product)!.availability].tone">{{ AVAILABILITY[lineFor(item.product)!.availability].label }}</span>
                </div>
              </div>
            </template>
            <p v-else-if="item.type === 'travel'" class="travel">{{ item.label }}</p>
            <div v-else-if="item.type === 'gap'" class="gap">
              <p class="font-bold">{{ item.minutes >= 90 ? `${Math.round(item.minutes / 30) / 2} hours` : `${item.minutes} minutes` }} free before the drive back</p>
              <p class="mt-0.5 text-[0.8125rem] text-theme-muted">Time to sit by the water and do nothing at all.</p>
            </div>
            <template v-else-if="item.type === 'end'">
              <span class="node is-end" aria-hidden="true" />
              <p class="end">{{ item.label }}</p>
            </template>
          </li>
        </ol>
        <p class="ml-[5.25rem] mt-3 text-xs text-theme-muted">Times are my suggestion; each partner confirms theirs.</p>
      </section>
    </template>

    <!-- The meter and the talk bar -->
    <div v-if="bookable" class="dock">
      <div class="mx-auto max-w-2xl px-4">
        <p v-if="reply" class="mb-2 rounded-ds-l bg-ds-surface-muted px-3 py-2 text-sm" aria-live="polite">{{ reply }}</p>
        <div class="flex items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-xl font-extrabold tracking-[-0.02em]">
              <template v-if="quote?.totalPesewas != null">{{ formatCedis(quote.totalPesewas) }} <span class="text-sm font-semibold text-theme-muted">for {{ guests }}, {{ formatCedis(quote.perPersonPesewas) }} each</span></template>
              <template v-else-if="quote">{{ formatCedis(quote.pricedTotalPesewas) || 'GH₵0' }} <span class="text-sm font-semibold text-theme-muted">so far for {{ guests }}</span></template>
              <template v-else>Pricing your day…</template>
            </p>
            <div class="meter" role="progressbar" :aria-valuenow="progress" aria-valuemin="0" aria-valuemax="100" :aria-label="`${priced} of ${quote?.lines.length ?? 0} stops priced`"><span :style="{ width: `${progress}%` }" /></div>
            <p v-if="quote" class="mt-1 text-xs text-theme-muted">{{ priced }} of {{ quote.lines.length }} stops priced<template v-if="toConfirm">, {{ toConfirm }} to confirm with partners</template></p>
          </div>
          <NuxtLink v-if="!config.bookingOpen" :to="`/${t.slug}#signup-h`" class="shrink-0 rounded-ds-m bg-theme-accent px-3.5 py-2.5 text-center text-sm font-bold text-theme-accent-ink">Tell me when<br>booking opens</NuxtLink>
        </div>
        <form class="talk mt-3" @submit.prevent="said.trim() && applyChange(said)">
          <label for="plan-talk" class="sr-only">Change the plan in your own words</label>
          <input id="plan-talk" v-model="said" type="text" autocomplete="off" enterkeyhint="go" :placeholder="speech.listening.value ? (speech.heard.value || 'Listening…') : 'Make it 6 people on Sunday'" class="min-w-0 flex-1 bg-transparent py-2.5 text-base outline-none placeholder:text-ds-ink-muted">
          <button v-if="said.trim()" type="submit" class="h-10 shrink-0 rounded-full bg-theme-accent px-4 text-sm font-bold text-theme-accent-ink">Change</button>
          <button v-if="speech.supported.value" type="button" class="orb" :class="{ 'is-listening': speech.listening.value }" :aria-pressed="speech.listening.value" :aria-label="speech.listening.value ? 'Stop listening' : 'Say a change'" @click="speech.toggle()">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0" /><path d="M12 17v5" /></svg>
          </button>
        </form>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pass { position: relative; display: flex; overflow: hidden; border-radius: var(--ds-radius-xl); background: var(--theme-accent); color: var(--theme-accent-ink); }
.pass-main { flex: 1; min-width: 0; padding: 1rem 1rem 1.125rem 1.125rem; }
.pass-stub { width: 8.5rem; flex: none; display: flex; flex-direction: column; gap: 0.5rem; padding: 0.875rem 0.75rem; border-left: 2px dashed rgb(255 255 255 / 0.45); }
.pass::before, .pass::after { content: ""; position: absolute; right: calc(8.5rem - 9px); width: 18px; height: 18px; border-radius: 50%; background: var(--theme-bg); }
.pass::before { top: -9px; }
.pass::after { bottom: -9px; }
.stub-field { position: relative; display: flex; flex-direction: column; border-radius: 12px; padding: 0.375rem 0.625rem; background: rgb(255 255 255 / 0.16); }
.stub-label { font-size: 0.6875rem; opacity: 0.85; }
.stub-value { font-size: 0.9375rem; font-weight: 800; }
.stub-date { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.stub-date:focus-visible + * , .stub-field:focus-within { outline: 2px solid currentColor; outline-offset: 2px; }
.stub-step { width: 26px; height: 26px; border-radius: 50%; background: rgb(255 255 255 / 0.22); font-weight: 800; line-height: 1; }
.stub-step:disabled { opacity: 0.4; }

.sky-wrap { position: relative; padding: 0.5rem 0; }
.sky { position: absolute; left: 3.25rem; top: 0; bottom: 2.75rem; width: 22px; border-radius: 11px; background: linear-gradient(180deg, #fde2c4 0%, #fff1c9 12%, #cfe9f7 30%, #9fd3ee 55%, #fbd59a 82%, #f0a37a 100%); }
.row { position: relative; display: flex; align-items: flex-start; gap: 0.75rem; min-height: 3.5rem; padding-bottom: 0.75rem; }
.hour { width: 2.75rem; flex: none; padding-top: 0.75rem; text-align: right; font-size: 0.75rem; font-weight: 700; color: var(--theme-muted); font-variant-numeric: tabular-nums; }
.node { position: absolute; left: 3.625rem; top: 1rem; width: 12px; height: 12px; border-radius: 50%; background: #fff; border: 3px solid var(--theme-accent); }
.node.is-end { border-color: #f0a37a; }
.card { margin-left: 1.75rem; flex: 1; min-width: 0; padding: 0.75rem 0.875rem; border: 1px solid var(--theme-border); border-radius: var(--ds-radius-l); background: var(--theme-bg); box-shadow: 0 2px 8px rgb(34 34 34 / 0.05); }
.card.is-addon { padding: 0.5rem 0.875rem; }
.travel { margin: 0.25rem 0 0 1.75rem; flex: 1; padding: 0.375rem 0 0.375rem 0.875rem; border-left: 2px dashed var(--theme-border); font-size: 0.8125rem; color: var(--theme-muted); }
.gap { margin-left: 1.75rem; flex: 1; padding: 0.75rem 0.875rem; border: 2px dashed #e3cfa8; border-radius: var(--ds-radius-l); background: rgb(255 255 255 / 0.7); font-size: 0.875rem; }
.end { margin: 0.625rem 0 0 1.75rem; font-weight: 700; font-size: 0.875rem; }
.pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 0.75rem; font-weight: 700; }
.pill.ok { background: #e6f3ec; color: var(--ds-success); }
.pill.req { background: #fff4dc; color: var(--ds-warning); }
.pill.no { background: #fbebeb; color: var(--ds-danger); }
.pill.tbc { background: #f1f1f1; color: #555; }

.dock { position: fixed; left: 0; right: 0; bottom: 0; z-index: 20; padding: 0.875rem 0 1rem; border-radius: 24px 24px 0 0; background: var(--theme-bg); box-shadow: 0 -4px 16px rgb(34 34 34 / 0.08); }
.meter { margin-top: 0.375rem; height: 6px; width: 12rem; max-width: 100%; overflow: hidden; border-radius: 3px; background: #eee; }
.meter span { display: block; height: 100%; background: var(--theme-accent); transition: width 500ms ease-out; }
.talk { display: flex; align-items: center; gap: 0.5rem; padding: 0.25rem 0.25rem 0.25rem 1rem; border: 1px solid var(--ds-line); border-radius: 999px; background: var(--ds-surface-raised); }
.orb { width: 2.75rem; height: 2.75rem; flex: none; display: flex; align-items: center; justify-content: center; border-radius: 50%; color: var(--ds-ink); background: radial-gradient(circle at 35% 30%, #fbe3b0 0%, var(--ds-sun) 42%, var(--ds-mango) 100%); }
.orb.is-listening { animation: halo 1.4s ease-in-out infinite; }
@keyframes halo { 0%, 100% { box-shadow: 0 0 0 5px rgb(242 179 61 / 0.25); } 50% { box-shadow: 0 0 0 10px rgb(242 179 61 / 0.3); } }
@media (prefers-reduced-motion: reduce) {
  .meter span { transition: none; }
  .orb.is-listening { animation: none; }
}
</style>
