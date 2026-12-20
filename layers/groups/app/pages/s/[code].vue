<script setup lang="ts">
/**
 * The guest of honour's link, /s/<code> (#134, D180; canvas "Surprise mode
 * (#134)", the mix chosen 16 Dec). Before the day: the organisers' teaser,
 * what to wear and a countdown to the pick-up, if they let those show. From
 * the first day: each stop sealed with its clue until it opens (the surprise's own minutes, 30 by default
 * before it starts, or at the reveal time), then what, when and where. The
 * server decides what is open on every look, so the page never holds a
 * sealed stop; it looks again every minute while it's on screen. No names,
 * prices or the group's link. Not indexed; no cookies.
 */
import type { SurpriseView } from '../../../shared/utils/surprise'

definePageMeta({ layout: 'guest', auth: false })

const route = useRoute()
const code = String(route.params.code ?? '')
if (!GROUP_CODE.test(code)) throw createError({ statusCode: 404, statusMessage: 'Nothing here', fatal: true })
const { data, error } = await useFetch<SurpriseView>(`/api/surprise/${code}`, { key: `surprise-${code}` })
if (error.value || !data.value) throw createError({ statusCode: 404, statusMessage: 'Nothing here any more', fatal: true })
const view = ref<SurpriseView>(data.value)

const now = ref(Date.now())
const left = computed(() => view.value.startsAt ? surpriseCountdown(view.value.startsAt, now.value) : null)
const longDay = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const clock = (iso: string) => iso.slice(11, 16)
const opened = computed(() => view.value.stops.filter(s => s.open).length)

async function look() {
  now.value = Date.now()
  try {
    view.value = await $fetch<SurpriseView>(`/api/surprise/${code}`)
  }
  catch { /* no signal: keep what's shown */ }
}
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  timer = setInterval(() => { if (document.visibilityState === 'visible') look() }, 60_000)
  document.addEventListener('visibilitychange', onVisible)
})
function onVisible() {
  if (document.visibilityState === 'visible') look()
}
onBeforeUnmount(() => {
  clearInterval(timer)
  document.removeEventListener('visibilitychange', onVisible)
})

useSeoMeta({
  title: 'Something is planned for you',
  ogTitle: 'Something is planned for you',
  description: 'Keep the day free. More soon.',
  ogDescription: 'Keep the day free. More soon.',
  robots: 'noindex, nofollow'
})
useHead({ titleTemplate: null, meta: [{ name: 'referrer', content: 'no-referrer' }] })
</script>

<template>
  <div class="mx-auto max-w-xl px-4 pb-16 pt-6 font-sans">
    <section class="card-hero" aria-labelledby="tease">
      <p class="text-[0.8125rem] font-bold">{{ view.forName }}, your friends have planned something</p>
      <h1 id="tease" class="mt-2 font-heading text-[1.875rem] font-extrabold leading-[1.1] tracking-[-0.02em]">{{ view.tease }}</h1>
      <p v-if="view.wear" class="mt-2 text-lg font-bold">Wear: {{ view.wear }}</p>
      <p v-if="view.date" class="mt-2 text-base font-bold">{{ longDay(view.date) }}<template v-if="view.pickup"> · pick-up {{ view.pickup }}</template></p>
      <div v-if="left && !view.onTheDay" class="mt-4 grid grid-cols-3 gap-2" role="timer" aria-live="off">
        <p class="tick"><b>{{ left.days }}</b><span>{{ left.days === 1 ? 'day' : 'days' }}</span></p>
        <p class="tick"><b>{{ left.hours }}</b><span>{{ left.hours === 1 ? 'hour' : 'hours' }}</span></p>
        <p class="tick"><b>{{ left.minutes }}</b><span>{{ left.minutes === 1 ? 'minute' : 'minutes' }}</span></p>
      </div>
    </section>

    <OfflineNote text="No signal. This is what had opened when you last looked." class="mt-3" />

    <template v-if="view.onTheDay">
      <h2 class="mt-6 text-lg font-extrabold">Your day<template v-if="view.stops.length"> · {{ opened }} of {{ view.stops.length }} open</template></h2>
      <ol class="sky mt-3">
        <li v-for="(s, i) in view.stops" :key="i" class="row">
          <span class="hour">{{ s.open ? s.time : '' }}</span>
          <div v-if="s.open" class="stop">
            <p class="font-extrabold">{{ s.label }}</p>
            <p v-if="s.place" class="text-[0.8125rem] text-theme-muted">{{ s.place }}</p>
          </div>
          <div v-else class="stop sealed">
            <p class="font-extrabold">{{ s.opensAt ? `Sealed until ${clock(s.opensAt)}` : 'Sealed for now' }}</p>
            <p v-if="s.clue" class="text-[0.8125rem]">Clue: {{ s.clue }}</p>
          </div>
        </li>
      </ol>
    </template>
    <p v-else class="mt-5 text-sm text-theme-muted">That's all for now. Come back on the day: the plan opens one part at a time.</p>
  </div>
</template>

<style scoped>
.card-hero { padding: 1.375rem 1.25rem; border-radius: 26px; background: var(--theme-accent, var(--ds-primary)); color: var(--theme-accent-ink, #fff); }
.tick { display: flex; flex-direction: column; align-items: center; padding: 0.625rem; border-radius: 14px; background: rgb(0 0 0 / 0.18); }
.tick b { font-size: 1.625rem; font-weight: 800; line-height: 1.1; font-variant-numeric: tabular-nums; }
.tick span { font-size: 0.75rem; }
.sky { position: relative; display: flex; flex-direction: column; gap: 0.625rem; padding: 0; list-style: none; }
.sky::before { content: ''; position: absolute; left: 3.25rem; top: 0; bottom: 0; width: 0.875rem; border-radius: 0.5rem; background: linear-gradient(180deg, #fde2c4 0%, #fff1c9 14%, #cfe9f7 34%, #9fd3ee 58%, #fbd59a 84%, #f0a37a 100%); }
.row { position: relative; display: flex; align-items: flex-start; gap: 0.75rem; }
.hour { width: 2.75rem; flex: none; padding-top: 0.875rem; text-align: right; font-size: 0.75rem; font-weight: 700; color: var(--ds-ink-muted); font-variant-numeric: tabular-nums; }
.stop { flex: 1; min-width: 0; margin-left: 1.5rem; padding: 0.75rem 0.875rem; border: 1px solid var(--ds-line); border-radius: 18px; background: #fff; color: var(--ds-ink); }
.stop.sealed { border: 2px dashed var(--ds-line-strong); background: var(--ds-surface-muted); }
</style>
