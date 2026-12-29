<script setup lang="ts">
/**
 * /organise/earnings (#992, D429, canvas "Organisers", earnings A): what a
 * tour organiser has earned, trip by trip, with the next payment on top. Read
 * once the page is on the phone, as /organise is, so the page itself is the
 * same for everyone. Their own amounts only: never a rate, a margin or a guest.
 */
import type { OrganiserEarnings } from '../../../server/utils/organiserEarnings'
import type { EarningLine } from '../../../shared/utils/organiserEarnings'

definePageMeta({ layout: 'guest', auth: false })
const brand = useSiteBrand()
useThemeSkin(null)
useSeoMeta({ title: `What you've earned · ${brand.name}`, robots: 'noindex, nofollow' })
useHead({ titleTemplate: null })

const e = ref<OrganiserEarnings & { name: string, pausedOn: string | null } | null>(null)
const state = ref<'loading' | 'ready' | 'out' | 'none' | 'failed'>('loading')
const support = whatsappLink(useRuntimeConfig().public.supportWhatsapp as string | undefined)
async function load() {
  state.value = 'loading'
  try {
    e.value = await $fetch('/api/organiser/earnings')
    state.value = 'ready'
  }
  catch (err) {
    const status = (err as { statusCode?: number }).statusCode
    state.value = status === 401 ? 'out' : status === 403 ? 'none' : 'failed'
  }
}
onMounted(load)

const date = (d: string, o: Intl.DateTimeFormatOptions) => formatDate(new Date(`${d}T00:00:00Z`), { timeZone: 'UTC', ...o })
const day = (d: string) => date(d, { day: 'numeric', month: 'long' })
const monday = (d: string) => date(d, { weekday: 'long', day: 'numeric', month: 'long' })
const month = (m: string) => date(`${m}-01`, { month: 'long', year: 'numeric' })
const about = (t: EarningLine) => [t.code, t.byPage ? 'from your page' : null, t.amountPesewas == null ? 'booked' : null, t.partRefunded ? 'part refunded' : null].filter(Boolean).join(' · ')
const tag = (t: EarningLine) => ({ to_come: 'Counts after the trip', working: 'Being worked out', due: !t.amountPesewas ? 'Nothing was kept' : t.dueOn ? `Due ${day(t.dueOn)}` : 'Saved up for you', on_list: 'On the payment list', paid: `Paid ${day(t.paidOn ?? t.lastDay)}` })[t.state]
</script>

<template>
  <div class="mx-auto max-w-xl px-4 pb-10 pt-6 font-sans">
    <NuxtLink to="/organise" class="text-sm font-semibold underline underline-offset-2">Your trips</NuxtLink>
    <h1 class="mt-2 font-heading text-[1.875rem] font-extrabold leading-[1.1] tracking-[-0.02em]">What you've earned</h1>

    <p v-if="state === 'loading'" class="mt-5 text-sm" role="status">One moment…</p>
    <p v-else-if="state === 'failed'" class="mt-5 text-base" role="alert">I couldn't look that up. <button type="button" class="font-bold underline" @click="load">Try again</button></p>
    <template v-else-if="state === 'out'">
      <p class="mt-3 text-base">Sign in to see it.</p>
      <NuxtLink to="/signin?redirect=/organise/earnings" class="main mt-5">Sign in</NuxtLink>
    </template>
    <template v-else-if="state === 'none'">
      <p class="mt-3 text-base">This is for tour organisers, once their page is live.</p>
      <NuxtLink to="/organise" class="main mt-5">Become an organiser</NuxtLink>
    </template>

    <template v-else-if="e">
      <section v-if="e.pausedOn" class="note mt-4" aria-labelledby="e-paused">
        <h2 id="e-paused" class="text-lg font-extrabold">Your page is paused</h2>
        <p class="mt-1 text-base">You still get your share of every trip booked before {{ day(e.pausedOn) }}, once it's over. Trips booked while you're paused don't earn.</p>
        <a v-if="support" :href="support" target="_blank" rel="noopener" class="chip mt-3">Ask a person<span class="sr-only"> (opens WhatsApp)</span></a>
      </section>

      <template v-if="e.trips.length">
        <section v-if="e.next" class="next mt-4" aria-labelledby="e-next">
          <h2 id="e-next" class="text-sm">{{ e.next.waits ? 'Saved up for you' : 'On its way to you' }}</h2>
          <p class="mt-0.5 text-[2.5rem] font-extrabold leading-[1.1] tracking-[-0.02em]">{{ formatCedis(e.next.amountPesewas) }}</p>
          <p class="mt-1 text-sm">
            <template v-if="e.next.waits">It goes out once it reaches {{ formatCedis(e.minPesewas) }}, on a first Monday of the month.</template>
            <template v-else-if="e.next.on">On the payment list for {{ monday(e.next.on) }}.</template>
            <template v-else>On the payment list now.</template>
            <template v-if="e.taxPesewas && !e.next.waits"> {{ formatCedis(e.taxPesewas) }} of it is withholding tax, which goes to GRA in your name.</template>
          </p>
          <p v-if="!e.hasAccount" class="mt-2 text-sm font-bold">I don't have your mobile money yet, so I can't send it. <a v-if="support" :href="support" target="_blank" rel="noopener" class="underline">Tell a person</a></p>
        </section>
        <dl class="mt-3 grid grid-cols-2 gap-2.5">
          <div class="card"><dt class="text-sm">Still to come</dt><dd class="text-[1.375rem] font-extrabold">{{ e.toCome === 1 ? '1 trip' : `${e.toCome} trips` }}</dd></div>
          <div class="card"><dt class="text-sm">Paid so far</dt><dd class="text-[1.375rem] font-extrabold">{{ formatCedis(e.paidPesewas) ?? 'GH₵0' }}</dd></div>
        </dl>
        <p class="mt-4 text-base">A trip counts once it's over. I pay for a whole month on the first Monday after it.</p>

        <h2 class="mt-6 font-heading text-[1.375rem] font-extrabold">Your trips</h2>
        <ul class="mt-2">
          <li v-for="t in e.trips" :key="t.code" class="flex items-start gap-3 border-t border-ds-line py-3.5">
            <span class="w-14 flex-none text-center"><b class="block text-[1.375rem] leading-6">{{ date(t.date, { day: 'numeric' }) }}</b><span class="text-xs">{{ date(t.date, { month: 'short' }) }}</span></span>
            <span class="min-w-0 flex-1"><b class="block break-words font-extrabold">{{ t.title }}</b><span class="block text-sm">{{ about(t) }}</span><span class="tag mt-1.5" :class="t.state">{{ tag(t) }}</span></span>
            <b v-if="t.amountPesewas != null" class="whitespace-nowrap">{{ formatCedis(t.amountPesewas) ?? 'GH₵0' }}</b>
          </li>
        </ul>
        <section v-if="e.months.length" class="mt-6" aria-labelledby="e-st">
          <h2 id="e-st" class="font-heading text-[1.375rem] font-extrabold">Statements</h2>
          <ul class="mt-2 flex flex-wrap gap-2"><li v-for="m in e.months" :key="m"><a :href="`/api/organiser/statement?month=${m}`" class="chip" download><span>{{ month(m) }} (PDF)<span class="sr-only">, statement</span></span></a></li></ul>
        </section>
      </template>
      <section v-else class="card mt-4">
        <h2 class="text-[1.375rem] font-extrabold">Your first trip starts it</h2>
        <p class="mt-1 text-base">When a trip you opened is booked and over, your share shows here. Travellers pay me, never you.</p>
        <NuxtLink v-if="!e.pausedOn" to="/#occasions" class="main mt-3">Plan a trip</NuxtLink>
      </section>
    </template>
  </div>
</template>

<style scoped>
.main { display: flex; align-items: center; justify-content: center; min-height: 3.25rem; padding: 0 1.25rem; border-radius: 999px; background: var(--ds-primary); color: #fff; font-weight: 800; text-align: center; }
.chip { display: inline-flex; align-items: center; min-height: 2.75rem; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-size: 0.875rem; font-weight: 700; }
.note { padding: 1rem; border-radius: 16px; background: var(--ds-surface-tint); }
.next { padding: 1.125rem; border-radius: 22px; background: var(--ds-primary); color: #fff; }
.card { padding: 0.875rem 1rem; border-radius: 16px; background: var(--ds-surface-muted); }
.tag { display: inline-flex; align-items: center; min-height: 1.625rem; padding: 0 0.625rem; border-radius: 999px; background: var(--ds-surface-muted); color: var(--ds-ink); font-size: 0.8125rem; font-weight: 700; }
.tag.due, .tag.on_list { background: var(--ds-calm); }
.tag.paid { background: var(--ds-surface-tint); }
a:focus-visible, button:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
