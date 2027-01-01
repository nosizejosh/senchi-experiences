<script setup lang="ts">
/**
 * The way into a public hunt, from a booking's own link (#1336; canvas
 * "Hunts by the ticket", The way in): who is in already, what the team calls
 * you, then 18 and over in a dialog, said by each person for themselves
 * (D383). Saying no keeps nothing. Taking over a place from an old phone asks
 * the same.
 */
import { cleanPlayerName, HUNT_ADULT_WORDS } from '../../shared/utils/huntSeats'
import { huntCount } from '../../shared/utils/hunt'
import { huntError } from '../composables/useHunt'
import type { EntryView } from '../../server/utils/huntEntry'

const props = defineProps<{ entry: EntryView, join: (name: string, as?: string) => Promise<void> }>()
const day = (iso: string) => formatDate(new Date(iso), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const when = computed(() => `${day(props.entry.startsAt)}, ${props.entry.startsAt.slice(11, 16)} to ${props.entry.endsAt.slice(11, 16)}`)
/** Places nobody has taken: mine first, then friends' */
const free = computed(() => Math.max(0, props.entry.tickets - props.entry.people.length))
const SHOWN = 8

const name = ref('')
const problem = ref('')
const box = ref<HTMLInputElement | null>(null)
/** Whose place they are taking over, when every ticket is in */
const as = ref<{ id: string, firstName: string } | null>(null)
const dlg = ref<HTMLDialogElement | null>(null)
const no = ref(false)
const busy = ref(false)
function ask(who: { id: string, firstName: string } | null = null) {
  as.value = who
  problem.value = ''
  if (!who && !cleanPlayerName(name.value)) {
    problem.value = 'Give a first name: letters only, up to 30.'
    box.value?.focus()
    return
  }
  dlg.value?.showModal()
}
async function yes() {
  busy.value = true
  try { await props.join(as.value ? '' : name.value, as.value?.id) }
  catch (e) { problem.value = huntError(e) }
  busy.value = false
  dlg.value?.close()
}
function saidNo() {
  dlg.value?.close()
  name.value = ''
  no.value = true
}
</script>

<template>
  <div>
    <section v-if="no" class="plain mt-5" role="status">
      <h2 class="text-lg font-extrabold">This one is for 18 and over</h2>
      <p class="mt-1.5">I can't let you into this hunt. Tell whoever sent you the link: the place is still free for someone else.</p>
      <p class="mt-2 text-sm">I kept nothing about you.</p>
      <button type="button" class="small mt-3" @click="no = false">Someone else has the phone now</button>
    </section>

    <template v-else-if="entry.entry === 'join'">
      <h2 class="mt-5 text-2xl font-extrabold">Your place is waiting</h2>
      <p class="mt-1">{{ when }}.</p>
      <ul class="seats" aria-label="Places on this booking">
        <li v-for="p in entry.people.slice(0, SHOWN)" :key="p.id"><span class="seat is-in" aria-hidden="true">{{ p.firstName.charAt(0) }}</span>{{ p.firstName }}</li>
        <li><span class="seat" aria-hidden="true" />You</li>
        <li v-if="free > 1"><span class="seat" aria-hidden="true">{{ free > 2 ? free - 1 : '' }}</span>{{ free > 2 ? 'Friends' : 'A friend' }}</li>
      </ul>
      <p class="mt-2 text-sm text-theme-muted">{{ entry.tickets === 1 ? '1 ticket' : `${entry.tickets} tickets` }} on this booking. {{ entry.people.length ? `${entry.people.length} ${entry.people.length === 1 ? 'is' : 'are'} in.` : 'Nobody is in yet.' }}</p>
      <form class="mt-6" novalidate @submit.prevent="ask()">
        <label for="hunt-me" class="text-lg font-extrabold">What does your team call you?</label>
        <input id="hunt-me" ref="box" v-model="name" class="field mt-2" maxlength="30" autocomplete="given-name" enterkeyhint="go" :aria-invalid="!!problem" aria-describedby="hunt-me-help">
        <p id="hunt-me-help" class="mt-2 text-sm text-theme-muted">Your team and your friends on this booking see it. I don't need your number.</p>
        <p v-if="problem" class="mt-2 font-semibold text-ds-danger" role="alert">{{ problem }}</p>
        <button type="submit" class="main mt-4">Take my place</button>
      </form>
    </template>

    <section v-else-if="entry.entry === 'in'" class="plain mt-5">
      <h2 class="text-lg font-extrabold">{{ entry.tickets === 1 ? 'The ticket is in' : `All ${entry.tickets} tickets are in` }}</h2>
      <p class="mt-1.5">Changed phones? Tap your name and carry on here. It stops working on the old one.</p>
      <div class="mt-3 flex flex-wrap gap-2"><button v-for="p in entry.people" :key="p.id" type="button" class="small" @click="ask(p)">{{ p.firstName }}</button></div>
      <p v-if="problem" class="mt-2 font-semibold text-ds-danger" role="alert">{{ problem }}</p>
    </section>

    <section v-else-if="entry.entry === 'early'" class="plain mt-5">
      <h2 class="text-lg font-extrabold">The lobby isn't open yet</h2>
      <p class="mt-1.5">It opens once the marshals are set. {{ entry.tickets === 1 ? 'Your place is safe' : `${huntCount(entry.tickets)} places are safe` }}, and this link will work then.</p>
      <p class="mt-2 text-sm">{{ when }}.</p>
    </section>

    <section v-else-if="entry.entry === 'gone'" class="plain mt-5">
      <h2 class="text-lg font-extrabold">This booking has no places now</h2>
      <p class="mt-1.5">It was cancelled or moved. Ask whoever sent you the link.</p>
    </section>
    <section v-else class="plain mt-5"><h2 class="text-lg font-extrabold">This hunt is over</h2></section>

    <dialog ref="dlg" class="adult" aria-labelledby="adult-h">
      <h2 id="adult-h" class="text-2xl font-extrabold">Are you 18 or over?</h2>
      <p v-for="w in HUNT_ADULT_WORDS" :key="w" class="mt-2.5">{{ w }}</p>
      <p class="mt-2.5 text-sm">I keep the day you said it and these words. I don't ask for your birthday.</p>
      <button type="button" class="main mt-4" :disabled="busy" @click="yes">Yes, I'm 18 or over</button>
      <button type="button" class="second mt-2.5" :disabled="busy" @click="saidNo">No, I'm not</button>
    </dialog>
  </div>
</template>

<style scoped>
.plain { padding: 1rem 1.125rem; border-radius: var(--ds-radius-l); background: var(--ds-surface-muted); color: var(--ds-ink); }
.seats { display: flex; flex-wrap: wrap; gap: 0.625rem; margin-top: 1.25rem; }
.seats li { display: flex; flex-direction: column; align-items: center; gap: 0.375rem; width: 4.25rem; font-size: 0.875rem; font-weight: 700; text-align: center; overflow-wrap: anywhere; }
.seat { display: grid; place-items: center; width: 56px; height: 56px; border: 2px dashed var(--ds-line-strong); border-radius: 50%; font-size: 1.25rem; font-weight: 800; }
.seat.is-in { border: 0; background: var(--ds-sun); color: var(--ds-ink); }
.seats li:nth-child(even) .is-in { background: var(--ds-hibiscus-deep); color: #fff; }
.field { width: 100%; min-height: 52px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-m); background: #fff; font-size: 1.0625rem; font-weight: 600; color: var(--ds-ink); }
.main, .second { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 52px; border-radius: 999px; font-weight: 800; }
.main { background: var(--ds-primary); color: var(--ds-on-primary); }
.main:disabled { background: var(--ds-surface-muted); color: var(--ds-ink-muted); }
.second { border: 1px solid var(--ds-line-strong); background: #fff; color: var(--ds-ink); }
.small { min-height: 44px; padding: 0 1.125rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; color: var(--ds-ink); font-weight: 700; }
.adult { width: min(calc(100vw - 2rem), 26rem); margin: auto; padding: 1.5rem 1.25rem 1rem; border: 0; border-radius: var(--ds-radius-xl); background: #fff; color: var(--ds-ink); }
.adult::backdrop { background: rgb(34 34 34 / 0.46); }
button:focus-visible, input:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
