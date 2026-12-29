<script setup lang="ts">
/**
 * A plan on Ask to join, for someone outside it (#1130, D428): its day and
 * price and who to ask, never who is in, a vote, a comment or where to meet;
 * on a surprise, nothing but the way to ask (D180). They ask, then this same
 * page says they are waiting, and changes by itself when an organiser answers.
 */
import { groupError, keepGroupToken, readGroupToken, type GroupView } from '../composables/useGroup'

const props = defineProps<{ view: GroupView, code: string, ready: boolean }>()
const emit = defineEmits<{ changed: [], back: [] }>()

const ask = computed(() => props.view.ask!)
const mine = computed(() => ask.value.mine)
const who = computed(() => ask.value.organiser ?? 'the organisers')
const Who = computed(() => ask.value.organiser ?? 'The organisers')
const title = computed(() => props.view.name || props.view.occasion)
const days = computed(() => [...new Set(props.view.stops.map(s => s.date))])
const day = (iso: string, long = true) => formatDate(new Date(`${iso}T00:00:00Z`), { weekday: long ? 'long' : 'short', day: 'numeric', month: 'long', timeZone: 'UTC' })
const price = computed(() => {
  const p = ask.value.price
  if (!p) return ''
  return p.perPersonPesewas == null ? 'price to confirm' : `about ${formatCedis(p.perPersonPesewas)} a person${p.toConfirm.length ? ' so far' : ''}`
})
const asking = ref(false)
const back = ref(false)
const busy = ref(false)

function asked(r: { in: boolean }) {
  asking.value = false
  if (r.in) emit('back')
  else emit('changed')
}
async function takeBack() {
  busy.value = true
  try {
    await $fetch(`/api/groups/${props.code}/ask`, { method: 'DELETE', headers: { [GROUP_MEMBER_HEADER]: readGroupToken(props.code) ?? '' } })
    keepGroupToken(props.code, null)
  }
  catch (e) {
    useGuestToast().add(groupError(e))
  }
  emit('changed')
  busy.value = false
}
</script>

<template>
  <div class="pb-6 font-sans">
    <div class="mx-auto max-w-xl px-4 pt-4">
      <header class="head">
        <p class="text-sm">{{ view.locked ? 'Planning together' : `${Who} ${ask.organiser ? 'is' : 'are'} planning this` }}</p>
        <h1 class="mt-0.5 font-heading text-[1.625rem] font-extrabold leading-tight tracking-[-0.02em]">{{ title }}</h1>
        <p v-if="view.date" class="mt-1.5 text-sm font-bold">{{ day(view.date) }}{{ view.nights ? `, ${view.nights} ${view.nights === 1 ? 'night' : 'nights'}` : '' }} · {{ price }}</p>
      </header>

      <section class="box mt-4" aria-live="polite">
        <template v-if="mine?.state === 'waiting'">
          <h2 class="font-heading text-[1.375rem] font-extrabold">You've asked, {{ mine.firstName }}</h2>
          <p class="mt-1">{{ Who }} {{ ask.organiser ? 'has' : 'have' }} your name. {{ mine.told ? `I'll message you when ${who} ${ask.organiser ? 'answers' : 'answer'}, and this page changes by itself.` : 'I can\'t message your number from here, so come back to this page on this phone: it changes by itself.' }}</p>
          <button type="button" class="mt-1 min-h-[44px] text-sm font-bold underline" :disabled="busy" @click="takeBack">Take it back</button>
        </template>
        <template v-else-if="mine?.state === 'declined'">
          <h2 class="font-heading text-[1.375rem] font-extrabold">Not this time</h2>
          <p class="mt-1">{{ Who }} can't add you to this one. You could plan a day of your own.</p>
          <NuxtLink to="/" class="line-btn mt-3">Plan a day</NuxtLink>
        </template>
        <template v-else-if="ask.state === 'open'">
          <h2 class="font-heading text-[1.375rem] font-extrabold">Want to come?</h2>
          <p class="mt-1 text-sm">Ask {{ who }}. Asking is free, and I'll tell you what {{ ask.organiser ? `${who} says` : 'they say' }}.</p>
          <button type="button" class="g-btn mt-3 w-full" :disabled="!ready" @click="asking = true">Ask to join</button>
        </template>
        <template v-else-if="ask.state === 'full'">
          <h2 class="font-heading text-[1.375rem] font-extrabold">A lot of people have asked</h2>
          <p class="mt-1">{{ Who }} {{ ask.organiser ? 'is' : 'are' }} still answering them. Try again tomorrow.</p>
        </template>
        <template v-else>
          <h2 class="font-heading text-[1.375rem] font-extrabold">Nobody new can join</h2>
          <p class="mt-1">{{ view.locked ? 'The day has started, or nobody is looking after this plan any more.' : 'Nobody is looking after this plan any more.' }}</p>
        </template>
        <p v-if="!mine" class="mt-1 text-center"><button type="button" class="min-h-[44px] text-sm font-bold underline" :disabled="!ready" @click="back = true">I'm in already, on another phone</button></p>
      </section>

      <OfflineNote text="No signal. This is the plan as it was when you last opened it." class="mt-3" />

      <section v-if="view.stops.length" class="mt-6" aria-labelledby="ga-day">
        <h2 id="ga-day" class="font-heading text-lg font-extrabold">{{ days.length > 1 ? 'The days' : 'The day' }}</h2>
        <template v-for="d in days" :key="d">
          <h3 v-if="days.length > 1" class="mt-3 text-sm font-extrabold">{{ day(d) }}</h3>
          <ol class="mt-1">
            <li v-for="(s, i) in view.stops.filter(x => x.date === d)" :key="`${s.product}-${i}`" class="stop"><span class="hour">{{ s.time }}</span><span>{{ s.label }}</span></li>
          </ol>
        </template>
        <p class="mt-3 text-[0.8125rem] text-ds-ink-muted">You'll see who's coming and where to meet once you're in.</p>
      </section>
    </div>
    <LazyGroupJoinSheet v-if="asking" mode="ask" :code="code" :trip-name="title" :invited-by="ask.organiser" @asked="asked" @close="asking = false" />
    <LazyGroupJoinSheet v-if="back" mode="back" :code="code" :trip-name="title" @done="emit('back')" @close="back = false" />
  </div>
</template>

<style scoped>
.head { padding: 1rem; border-radius: 22px; background: var(--theme-accent); color: var(--theme-accent-ink); }
.box { padding: 1rem; border: 2px solid var(--theme-accent); border-radius: 20px; }
.stop { display: flex; gap: 0.75rem; align-items: baseline; padding: 0.625rem 0; border-top: 1px solid var(--ds-line); }
.hour { width: 3rem; flex: none; font-size: 0.875rem; font-weight: 700; font-variant-numeric: tabular-nums; }
.g-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 52px; border-radius: 999px; background: var(--theme-accent); color: var(--theme-accent-ink); font-weight: 800; }
.g-btn:disabled { opacity: 0.6; }
.line-btn { display: inline-flex; align-items: center; min-height: 48px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; color: var(--ds-ink); font-weight: 700; }
button:focus-visible, a:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
