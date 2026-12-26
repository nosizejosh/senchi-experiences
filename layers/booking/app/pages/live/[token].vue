<script setup lang="ts">
/**
 * Share my trip, /live/<token> (#132, D207; canvas "Share my trip"): the
 * link a guest chose to send to family. Their first name, where the day is
 * (from partners' taps and the guest's own check-in), and each stop with its
 * time and who runs it. Never anyone else's name, a phone number, an
 * amount, a payment, the booking code, a map or a location. No sign-in, not
 * indexed; asks again every 30 seconds while it's open. A stopped or ended
 * link says so and nothing else. Guest page: no Nuxt UI.
 */
definePageMeta({ layout: 'guest', auth: false })

interface Family {
  state: 'on' | 'stopped' | 'ended' | 'called_off'
  name: string
  /** A quiet occasion, such as a funeral: still, with the calm logo (D355) */
  quiet: boolean
  headline?: string
  updated?: string | null
  live?: boolean
  stops?: Array<{ date: string, time: string, label: string, who: string, status: string | null }>
  endsAt?: string
}

const route = useRoute()
const token = String(route.params.token ?? '')
const appName = useSiteBrand().name
const { data, error } = await useFetch<Family>(`/api/live/${token}`, { key: `live-share-${token}` })
if (error.value || !data.value) throw createError({ statusCode: 404, statusMessage: 'Not found', fatal: true })
const f = computed(() => data.value!)

const checked = ref<string | null>(null)
let poll: ReturnType<typeof setInterval> | undefined
async function catchUp() {
  if (document.visibilityState !== 'visible' || f.value.state !== 'on') return
  // The page's own refresh isn't counted as an opening
  const next = await $fetch<Family>(`/api/live/${token}`, { query: { poll: '1' } }).catch(() => null)
  if (next) data.value = next
  checked.value = new Date().toISOString().slice(11, 16)
}
onMounted(() => {
  checked.value = new Date().toISOString().slice(11, 16)
  poll = setInterval(catchUp, 30_000)
  document.addEventListener('visibilitychange', catchUp)
})
onBeforeUnmount(() => {
  clearInterval(poll)
  document.removeEventListener('visibilitychange', catchUp)
})

const dayWords = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const days = computed(() => [...new Set((f.value.stops ?? []).map(s => s.date))])

useSeoMeta({
  title: () => `${f.value.name}'s trip · ${appName}`,
  description: () => `Follow ${f.value.name}'s day at Senchi.`,
  robots: 'noindex, nofollow'
})
useHead(() => ({ htmlAttrs: f.value.quiet ? { 'data-motion': 'still' } : {} }))
useHead({ titleTemplate: null, meta: [{ name: 'referrer', content: 'no-referrer' }] })
</script>

<template>
  <div class="mx-auto max-w-xl px-4 pb-24 pt-5 font-sans">
    <template v-if="f.state === 'on'">
      <section class="hero mt-2" aria-labelledby="live-h">
        <p class="hero-label">{{ f.live ? 'Live' : 'The plan' }}<template v-if="f.updated"> · updated {{ f.updated }}</template></p>
        <h1 id="live-h" class="mt-1 font-heading text-2xl font-extrabold leading-tight">{{ f.name }}'s trip</h1>
        <p class="mt-2 text-base" aria-live="polite">{{ f.headline }}</p>
      </section>
      <section v-for="d in days" :key="d" class="card mt-4" :aria-label="dayWords(d)">
        <h2 class="text-sm font-extrabold">{{ dayWords(d) }}</h2>
        <ul class="mt-2">
          <li v-for="s in (f.stops ?? []).filter(x => x.date === d)" :key="`${s.time}-${s.label}`" class="row">
            <b class="w-12 flex-none">{{ s.time || 'All day' }}</b>
            <span class="flex-1">{{ s.label }}<span class="block text-[0.8125rem] muted">{{ s.who }}</span><span v-if="s.status" class="pill mt-1">{{ s.status }}</span></span>
          </li>
        </ul>
      </section>
      <p class="mt-4 text-[0.8125rem] muted">{{ f.name }} shares this so you know the day is going well. The times are the plan; each status comes from the people running the day, not from a map. Checked {{ checked ?? '' }}.</p>
      <p v-if="f.endsAt" class="mt-1 text-[0.8125rem] muted">This link stops working at the end of {{ new Date(f.endsAt).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' }) }}.</p>
    </template>
    <section v-else class="card" aria-labelledby="ended-h">
      <h1 id="ended-h" class="text-xl font-extrabold">{{ f.state === 'ended' ? `${f.name}'s trip is over` : f.state === 'called_off' ? `${f.name}'s trip isn't going ahead` : `${f.name} has stopped sharing this trip` }}</h1>
      <p class="mt-2 text-sm">There's nothing more to see on this link.</p>
    </section>
    <p class="mt-6 text-[0.8125rem] muted">
      <a href="/" class="underline">{{ appName }}</a>: days out and stays at Senchi, near the Volta.
    </p>
  </div>
</template>

<style scoped>
.hero { padding: 1.125rem; border-radius: var(--ds-radius-xl); background: var(--ds-primary); color: var(--ds-on-primary, #fff); }
.hero-label { font-size: 0.75rem; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; }
.card { padding: 1rem; border: 1px solid var(--ds-line); border-radius: var(--ds-radius-l); background: var(--ds-surface-raised); color: var(--ds-ink); }
.row { display: flex; gap: 0.75rem; align-items: flex-start; padding: 0.625rem 0; font-size: 0.9375rem; }
.row + .row { border-top: 1px solid var(--ds-line); }
.pill { display: inline-block; padding: 0.125rem 0.625rem; border-radius: 999px; background: var(--ds-calm); color: var(--ds-success); font-size: 0.75rem; font-weight: 700; }
.muted { color: var(--ds-ink-muted); }
</style>
