<script setup lang="ts">
/**
 * Weather on the booking page (#135, D181; canvas "Weather-aware plans", the
 * mix chosen 16 Dec): for each outdoor stop whose forecast crosses the
 * partner's lines, one suggestion (the closest dry departure with room) with
 * Move, Other options and Keep; then what happened to the move. Nothing
 * moves until the partner says yes. Guest page: no Nuxt UI.
 */
interface Option { time: string, rainMm: number | null, windKmh: number | null, room: boolean, over: boolean }
interface Weather { checkedAt: string, rainMm: number | null, windKmh: number | null, tempC: number | null, over: boolean, better: { time: string } | null, options: Option[] }
interface Line { product: string, label: string, date: string, startTime: string | null, status: string, weather?: Weather | null, weatherKept?: boolean, move?: { to: string | null, answer: string | null } | null }

const props = defineProps<{ lines: Line[], code: string, token: string }>()
const emit = defineEmits<{ changed: [] }>()

const shown = computed(() => props.lines.filter(l => l.status !== 'cancelled' && l.status !== 'declined' && ((l.weather?.over && !l.weatherKept) || l.move)))
const open = ref<string | null>(null)
const busy = ref(false)
const problem = ref<string | null>(null)
const time = (l: Line) => (l.startTime ?? '').slice(0, 5)
const words = (o: { rainMm: number | null, windKmh: number | null }) => [o.rainMm != null && o.rainMm > 0 ? `rain ${o.rainMm} mm` : 'dry', o.windKmh != null ? `wind ${o.windKmh} km/h` : null].filter(Boolean).join(', ')
const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
const checked = (iso: string) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' })

async function choose(l: Line, body: { keep: true } | { to: string }) {
  busy.value = true
  problem.value = null
  try {
    await $fetch(`/api/bookings/${props.code}/weather`, { method: 'POST', body: { token: props.token, product: l.product, ...body } })
    open.value = null
    emit('changed')
  }
  catch (e) {
    problem.value = (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'That didn\'t work. Check your connection and try again.'
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <div v-if="shown.length" class="space-y-3">
    <section v-for="l in shown" :key="l.product" class="wx" :aria-label="`Weather for ${l.label}`">
      <template v-if="l.move && !l.move.answer">
        <p class="wx-label">Move asked</p>
        <p class="mt-1 font-extrabold">I've asked them to move {{ l.label }} to {{ l.move.to }}.</p>
        <p class="mt-1 text-sm">Your plan stays at {{ time(l) }} until they say yes. I'll show their answer here.</p>
      </template>
      <template v-else-if="l.move?.answer === 'yes'">
        <p class="wx-label">Moved</p>
        <p class="mt-1 font-extrabold">{{ l.label }} is now at {{ time(l) }}.</p>
      </template>
      <template v-else-if="l.move?.answer === 'no' && l.weather?.over && !l.weatherKept">
        <p class="wx-label">They can't move it</p>
        <p class="mt-1 font-extrabold">{{ l.label }} stays at {{ time(l) }}.</p>
        <p class="mt-1 text-sm">Your booking's terms still apply. Ask a person if you'd rather change something else.</p>
        <button type="button" class="wx-quiet mt-2" :disabled="busy" @click="choose(l, { keep: true })">OK, keep {{ time(l) }}</button>
      </template>
      <template v-else-if="l.weather">
        <p class="wx-label">Weather on {{ l.label }}</p>
        <p class="mt-1 text-[1.0625rem] font-extrabold leading-snug">
          {{ capital(words(l.weather)) }} forecast at {{ time(l) }}.<template v-if="l.weather.better"> I'd move it to {{ l.weather.better.time }}.</template>
        </p>
        <p class="mt-1 text-[0.8125rem]">Forecast from MET Norway, checked {{ checked(l.weather.checkedAt) }}. The partner confirms any move.</p>
        <button v-if="l.weather.better" type="button" class="wx-main mt-3 w-full" :disabled="busy" @click="choose(l, { to: l.weather.better.time })">Move to {{ l.weather.better.time }}</button>
        <div class="mt-1 flex justify-between gap-2">
          <button v-if="l.weather.options.length" type="button" class="wx-link" :aria-expanded="open === l.product" @click="open = open === l.product ? null : l.product">Other options</button>
          <button type="button" class="wx-link" :disabled="busy" @click="choose(l, { keep: true })">Keep {{ time(l) }}</button>
        </div>
        <ul v-if="open === l.product" class="mt-2 space-y-2">
          <li v-for="o in l.weather.options" :key="o.time">
            <button type="button" class="wx-opt" :disabled="busy || !o.room" @click="choose(l, { to: o.time })">
              <b>{{ o.time }}</b>
              <span class="flex-1 text-left">{{ words(o) }}</span>
              <span class="text-[0.8125rem]">{{ !o.room ? 'Full' : o.over ? 'Also wet' : 'Ask for this' }}</span>
            </button>
          </li>
        </ul>
      </template>
      <p v-if="problem" class="mt-2 text-sm font-semibold text-ds-danger" role="alert">{{ problem }}</p>
    </section>
  </div>
</template>

<style scoped>
.wx { padding: 0.875rem 1rem; border: 2px solid #e8b04a; border-radius: 20px; background: #fffaf0; color: var(--ds-ink); }
.wx-label { font-size: 0.75rem; font-weight: 800; letter-spacing: 0.03em; text-transform: uppercase; color: #7a4b00; }
.wx-main { min-height: 52px; border-radius: 999px; background: var(--theme-accent, var(--ds-primary)); color: var(--theme-accent-ink, #fff); font-weight: 800; }
.wx-quiet { min-height: 44px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-weight: 700; }
.wx-link { min-height: 44px; padding: 0 0.25rem; font-size: 0.875rem; font-weight: 700; text-decoration: underline; }
.wx-opt { display: flex; width: 100%; align-items: center; gap: 0.625rem; min-height: 48px; padding: 0.5rem 0.75rem; border: 1px solid var(--ds-line); border-radius: 14px; background: #fff; font-size: 0.875rem; }
.wx-opt:disabled { opacity: 0.6; }
button:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
