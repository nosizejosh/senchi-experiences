<script setup lang="ts">
/**
 * On the shared plan of a trip that was open to join (#892, D416, D417): for
 * someone who joined, that they're in, what happens next, whether the
 * organiser has their number, and the way out; for its organiser, how full it
 * is and the way to change it.
 */
import { groupError, keepGroupToken, useGroupApi, type GroupView } from '../../../groups/app/composables/useGroup'

const props = defineProps<{ view: GroupView, code: string }>()
const emit = defineEmits<{ changed: [], left: [], settings: [] }>()
const api = useGroupApi(props.code)
const o = computed(() => props.view.open!)
const who = computed(() => o.value.organiser?.name ?? 'The organiser')
const me = computed(() => props.view.me!)
/** On the list: me, the people I brought (the ones I may change), and the first few of the others */
const mine = computed(() => props.view.roster.some(r => r.memberId === me.value.id))
const brought = computed(() => props.view.roster.filter(r => r.canEdit && r.memberId !== me.value.id).map(r => r.firstName))
const others = computed(() => props.view.roster.filter(r => !r.canEdit).map(r => r.firstName))
const list = (names: string[]) => names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? ''
const placesWords = computed(() => brought.value.length ? `You, ${list(brought.value)} have ${brought.value.length + 1} places.`.replace(/^You, (\S+) have/, 'You and $1 have') : 'You have a place.')
const othersWords = computed(() => !others.value.length ? '' : ` Going with you: ${others.value.length > 5 ? `${others.value.slice(0, 4).join(', ')} and ${others.value.length - 4} more` : list(others.value)}.`)
const busy = ref(false)
const leaving = ref(false)
async function act(body: Record<string, unknown>, then: () => void) {
  busy.value = true
  try {
    await api.act(body)
    then()
  }
  catch (e) {
    useGuestToast().add(groupError(e))
  }
  finally {
    busy.value = false
  }
}
const share = (on: boolean) => act({ do: 'share', on }, () => {
  useGuestToast().add({ title: on ? `${who.value} can see your number, for this trip.` : `${who.value} can't see your number any more.` })
  emit('changed')
})
const leave = () => act({ do: 'leave' }, () => {
  keepGroupToken(props.code, null)
  emit('left')
})
</script>

<template>
  <section v-if="me.organiser" class="in" aria-label="People joining">
    <p class="text-lg font-extrabold">{{ o.state === 'open' ? 'Open to join' : o.state === 'full' ? 'Full' : o.state === 'booked' ? 'Booked, so closed to new people' : o.state === 'paused' ? 'Paused: nobody new can join' : 'Closed to new people' }}</p>
    <p class="mt-0.5 text-sm">{{ o.places - o.left }} of {{ o.places }} in{{ o.state === 'open' ? ` · join by ${tripDayShort(o.until)}` : '' }}</p>
    <p v-if="o.runs && o.state === 'open' && o.left" class="mt-1 text-sm">Ready to book before it's full? Close it first: the group then becomes the {{ o.places - o.left }} who are in.</p>
    <button v-if="o.runs" type="button" class="chip mt-3" @click="emit('settings')">Places, last day and numbers</button>
  </section>
  <section v-else class="in" aria-labelledby="oi-h">
    <h2 id="oi-h" class="text-lg font-extrabold">{{ mine ? `You're in, ${me.firstName}` : `${me.firstName}, you've joined the plan` }}</h2>
    <p v-if="mine" class="mt-1 text-sm">{{ placesWords }}{{ othersWords }}</p>
    <p v-if="!view.booking && o.organiser" class="mt-2 text-sm"><b>Next:</b> {{ who }} books the trip. Then I ask you for your share, here. If anyone asks you to pay another way, tell me first.</p>
    <label v-if="o.organiser" class="mt-3 flex items-start gap-3 text-sm">
      <input type="checkbox" class="mt-0.5 size-6 flex-none accent-ds-ink" :checked="!!o.sharing" :disabled="busy" @change="share(($event.target as HTMLInputElement).checked)">
      <span><b>{{ who }} can have my number</b>, for this trip only</span>
    </label>
    <button v-if="!leaving" type="button" class="chip mt-3" @click="leaving = true">We can't make it</button>
    <div v-else class="mt-3" role="group" aria-label="Give up your places?">
      <p class="text-sm font-bold">{{ view.booked || view.booking ? `Give up your place? Anything you've paid follows the booking's terms.${brought.length ? ` ${list(brought)} stay on the trip: tell ${who} if they aren't coming either.` : ''}` : 'Give up your places? They open for someone else, and I forget your number.' }}</p>
      <div class="mt-2 flex flex-wrap gap-2">
        <button type="button" class="chip" :disabled="busy" @click="leave">Yes, give them up</button>
        <button type="button" class="chip" :disabled="busy" @click="leaving = false">Keep them</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.in { padding: 1rem; border: 2px solid var(--theme-accent); border-radius: 20px; background: #fff; color: var(--ds-ink); }
.chip { display: inline-flex; align-items: center; min-height: 2.75rem; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-size: 0.875rem; font-weight: 700; }
.chip:disabled { opacity: 0.6; }
button:focus-visible, input:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
