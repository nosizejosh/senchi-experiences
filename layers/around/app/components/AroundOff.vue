<script setup lang="ts">
/**
 * Turning it on (canvas "People around: turning it on"): what others would
 * see, what they never do, what you're up for and from when. "Turn it on"
 * opens the 18-and-over dialog; only its yes turns anything on.
 */
import { ADULT_VERSION, ADULT_WORDS, UPS } from '../../shared/utils/around'
import type { AroundAct, AroundView } from '../../server/utils/aroundData'

const props = defineProps<{ view: AroundView, busy: boolean }>()
const emit = defineEmits<{ act: [AroundAct] }>()
const name = ref(props.view.me.firstName)
const ups = ref<string[]>([...props.view.me.ups])
const before = ref(props.view.me.daysBefore)
const asking = ref(false)
const problem = ref('')
const labels = computed(() => UPS.filter(u => ups.value.includes(u.key)).map(u => u.label))
const nameField = ref<HTMLInputElement | null>(null)
const picks = ref<{ focus: () => void } | null>(null)
function ask() {
  problem.value = !name.value.trim() ? 'Give your first name.' : !ups.value.length ? 'Pick at least one thing you\'re up for.' : ''
  if (!problem.value) asking.value = true
  else nextTick(() => (name.value.trim() ? picks.value : nameField.value)?.focus())
}
function yes() {
  asking.value = false
  emit('act', { do: 'on', adult: ADULT_VERSION, firstName: name.value, ups: ups.value, daysBefore: Number(before.value) })
}
const days = (n: number) => n === 0 ? 'The day it starts' : n === 1 ? '1 day before it starts' : `${n} days before it starts`
</script>

<template>
  <div>
    <p class="mt-2">Off until you turn it on, for this trip only. Only people who turned it on too can see you.</p>

    <section class="mt-5" aria-labelledby="ar-see">
      <h2 id="ar-see" class="text-xl font-extrabold">This is all they see</h2>
      <div class="seen mt-2">
        <p class="text-lg font-extrabold">{{ name.trim() || 'Your first name' }}</p>
        <p>Here for: {{ view.me.occasion.toLowerCase() }}</p>
        <p>{{ aroundDays(view.me.first, view.me.until) }}, somewhere in the {{ view.me.area }} Region</p>
        <p v-if="labels.length" class="mt-1 font-bold">{{ labels.join(', ') }}</p>
      </div>
      <p class="mt-3 text-sm"><b>Never shown:</b> where you are staying, the town, who you are with, your surname, number, email or photo.</p>
      <p class="mt-1.5 text-sm"><b>You can stop any time.</b> You disappear at once, and your tables and chats close.</p>
      <p v-if="view.rules.tell" class="mt-1.5 text-sm"><b>I'll message you</b> on the number or email you booked with, when someone asks for a seat at your table and when you get a yes.</p>
    </section>

    <form class="mt-6" novalidate @submit.prevent="ask">
      <label for="ar-name" class="text-lg font-extrabold">Your first name</label>
      <input id="ar-name" ref="nameField" v-model="name" class="field mt-1.5 w-full" maxlength="30" autocomplete="given-name">

      <AroundPicks ref="picks" v-model="ups" :most="view.rules.picks" class="mt-5" />

      <label for="ar-from" class="mt-5 block text-lg font-extrabold">When can people see you?</label>
      <select id="ar-from" v-model="before" class="field mt-1.5 w-full">
        <option v-for="n in view.rules.daysBefore + 1" :key="n" :value="view.rules.daysBefore + 1 - n">{{ days(view.rules.daysBefore + 1 - n) }}</option>
      </select>
      <p class="mt-1 text-sm">Until your trip ends.</p>

      <p v-if="problem" class="mt-3 font-bold text-ds-danger" role="alert">{{ problem }}</p>
      <button type="submit" class="main mt-5" :disabled="busy">Turn it on for this trip</button>
    </form>

    <LazySlideSheet v-if="asking" labelledby="ar-adult" @close="asking = false">
      <template #top><h2 id="ar-adult" class="font-heading text-xl font-extrabold">Are you 18 or over?</h2></template>
      <div class="px-5 pb-6 pt-1">
        <p>People around is for adults, and only the person who booked can turn it on.</p>
        <p class="said mt-3">“{{ ADULT_WORDS }}”</p>
        <p class="mt-3 text-sm">I keep the day you said it, with this wording.</p>
        <button type="button" class="main mt-4" @click="yes">Yes, turn it on</button>
        <button type="button" class="quiet mt-2" @click="asking = false">Not for me</button>
      </div>
    </LazySlideSheet>
  </div>
</template>

<style scoped>
.seen { padding: 1rem 1.125rem; border-radius: var(--ds-radius-l); background: var(--ds-calm); color: var(--ds-ink); }
.field { display: block; min-height: 52px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-m); background: #fff; font-size: 1rem; color: var(--ds-ink); }
.said { padding: 0.875rem 1rem; border-radius: var(--ds-radius-l); background: var(--ds-surface-tint); font-weight: 700; }
.main { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 52px; border-radius: 999px; background: var(--ds-primary); color: var(--ds-on-primary); font-weight: 800; }
.main:disabled { background: var(--ds-surface-muted); color: var(--ds-ink-muted); }
.quiet { width: 100%; min-height: 48px; font-weight: 700; text-decoration: underline; }
button:focus-visible, input:focus-visible, select:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
