<script setup lang="ts">
/**
 * A public hunt at the top of its booking (#1336; canvas "Hunts by the
 * ticket", Your booking): waiting for its least number, on, moved, or off
 * with the money on its way. Nothing on any other booking. It decides
 * nothing: "Get my money back" asks a person (D517).
 */
import { needWords } from '../../shared/utils/huntTicket'
import { huntError } from '../composables/useHunt'
import { useHuntCard } from '../composables/useHuntTicket'

const props = defineProps<{ code: string, token: string }>()
const { card, back } = await useHuntCard(props.code, props.token)
const day = (iso: string, long = false) => formatDate(new Date(`${iso}T00:00:00Z`), { weekday: long ? 'long' : 'short', day: 'numeric', month: long ? 'long' : 'short', timeZone: 'UTC' })
const by = computed(() => card.value ? `${day(card.value.decideAt.slice(0, 10))}, ${card.value.decideAt.slice(11, 16)}` : '')
const short = computed(() => card.value?.sold === 1 ? '1 has' : `${card.value?.sold} have`)

const ready = ref(false)
onMounted(() => { ready.value = true })
const busy = ref(false)
const problem = ref('')
/* One tap asks, the second gives the ticket up: from then it isn't counted */
const sure = ref(false)
async function getBack() {
  busy.value = true
  problem.value = ''
  try {
    await back()
    sure.value = false
  }
  catch (e) { problem.value = huntError(e) }
  busy.value = false
}
const share = () => `${location.origin}${card.value!.page}`
</script>

<template>
  <section v-if="card" class="hunt" :class="`is-${card.state}`" aria-labelledby="hunt-card">
    <template v-if="card.state === 'on'">
      <h2 id="hunt-card" class="h">It's on</h2>
      <p class="mt-1.5">{{ card.sold }} of you, {{ day(card.onDate, true) }} at {{ card.starts }}. {{ card.started ? (card.opened ? 'It has started: open the lobby to play.' : 'It has started.') : card.opened ? 'Pick your team in the lobby before the start.' : 'The lobby opens once the marshals are set.' }}</p>
      <NuxtLink v-if="card.opened && card.lobby" :to="card.lobby" class="btn is-main mt-3">Open the lobby</NuxtLink>
      <p v-if="card.opened && card.tickets > 1" class="mt-2 text-sm">Send its link to everyone you got a ticket for: each plays on their own phone.</p>
    </template>
    <template v-else-if="card.state === 'moved'">
      <h2 id="hunt-card" class="h">It moved to {{ day(card.onDate) }}</h2>
      <p class="mt-1.5">Too few people had tickets, so it's on {{ day(card.onDate, true) }}, same time, and your {{ card.tickets === 1 ? 'ticket' : 'tickets' }} moved with it.</p>
      <p v-if="card.asked" class="mt-2 font-bold" role="status">You asked for your money back. A person is seeing to it, and all of it goes back to where it came from.</p>
      <template v-else>
        <p class="mt-2 text-sm">Doesn't suit you? Ask before {{ by }} and all your money goes back.</p>
        <button v-if="!sure" type="button" class="btn mt-3" :disabled="!ready" @click="sure = true">Get my money back</button>
        <div v-else class="mt-3" role="group" aria-labelledby="hunt-sure">
          <p id="hunt-sure" class="font-bold">Give up your {{ card.tickets === 1 ? 'ticket' : 'tickets' }}? A person sends all your money back.</p>
          <div class="mt-2 flex flex-wrap gap-2">
            <button type="button" class="btn" :disabled="busy" @click="getBack">{{ busy ? 'Asking…' : 'Yes, send it back' }}</button>
            <button type="button" class="btn" :disabled="busy" @click="sure = false">Keep {{ card.tickets === 1 ? 'it' : 'them' }}</button>
          </div>
        </div>
      </template>
    </template>
    <template v-else-if="card.state === 'off'">
      <h2 id="hunt-card" class="h">It's off, and your {{ card.backPesewas ? formatCedis(card.backPesewas) : 'money' }} is going back</h2>
      <p class="mt-1.5">{{ card.calledOff ? (/[.!?]$/.test(card.calledOff) ? card.calledOff : `${card.calledOff}.`) : 'Too few people had tickets by the cutoff.' }} The money goes to where it came from. You don't need to do anything.</p>
      <NuxtLink to="/" class="btn mt-3">See what else is on</NuxtLink>
    </template>
    <template v-else>
      <h2 id="hunt-card" class="h">{{ needWords(card.sold, card.least) }}</h2>
      <p class="mt-1.5">{{ short }} a ticket and it needs {{ card.least }}. I count again on {{ by }}.</p>
      <HuntDots class="mt-3" :sold="card.sold" :least="card.least" small />
      <ShareButton v-if="card.page" class="mt-3" label="Bring a friend" :title="card.title" :text="`${card.title}, ${day(card.onDate)}. Come with me?`" :url="share" />
    </template>
    <p v-if="problem" class="mt-2 font-semibold text-ds-danger" role="alert">{{ problem }}</p>
  </section>
</template>

<style scoped>
.hunt { margin-top: 0.75rem; padding: 1rem; border-radius: var(--ds-radius-l); background: var(--ds-surface-muted); color: var(--ds-ink); }
.is-on { background: var(--ds-calm); }
.is-moved { background: var(--ds-surface-tint); }
.h { font-size: 1.125rem; font-weight: 800; line-height: 1.3; }
.btn { display: inline-flex; align-items: center; justify-content: center; min-height: 3rem; padding: 0 1.125rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; color: var(--ds-ink); font-size: 0.9375rem; font-weight: 700; }
.btn.is-main { display: flex; width: 100%; border: 0; background: var(--ds-primary); color: var(--ds-on-primary); font-size: 1rem; font-weight: 800; }
.btn:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
