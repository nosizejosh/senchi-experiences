<script setup lang="ts">
/**
 * One stop of a shared plan (#99, D160, canvas "Groups · B"): the question
 * the group is answering about it (vote, or for organisers settle or take it
 * back), its comments, and for organisers "Ask the group" when nothing is
 * open: a time, something else in its place, or keep or skip. On a surprise
 * plan (#134, D180) organisers also set the stop's clue for the guest of
 * honour and can open it early. Loaded only when a stop is tapped. Every
 * change goes to the server, which reprices.
 */
import { groupError, stillOpen, useGroupApi, type GroupStopView, type GroupView } from '../composables/useGroup'

const props = defineProps<{ view: GroupView, stop: GroupStopView, code: string }>()
const emit = defineEmits<{ changed: [], close: [], join: [] }>()

const api = useGroupApi(props.code)
const dlg = ref<HTMLDialogElement | null>(null)
const busy = ref(false)
const error = ref<string | null>(null)
onMounted(() => dlg.value?.showModal())

const me = computed(() => props.view.me)
// The undecided question on this stop: open, or past its closing time and waiting to be settled
const question = computed(() => {
  const q = props.view.questions.find(x => x.stop === props.stop.product && !x.settledOption)
  return q ? { ...q, open: stillOpen(q) } : null
})
const nameOf = (id: string) => props.view.members.find(m => m.id === id)?.firstName ?? 'Guest'
const faceOf = (id: string) => props.view.members.find(m => m.id === id)?.face ?? '?'
// Every comment on this stop, its questions' included, also once they are settled or taken back
const comments = computed(() => props.view.comments.filter(c => c.stop === props.stop.product))
const choice = ref<string | null>(null)
watch(question, q => { choice.value = q?.mine ?? null }, { immediate: true })
const closesWords = computed(() => question.value?.closesAt ? new Date(question.value.closesAt).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' }) : null)

async function run(body: Record<string, unknown>) {
  busy.value = true
  error.value = null
  try {
    await api.act(body)
    emit('changed')
    return true
  }
  catch (e) {
    error.value = groupError(e)
    return false
  }
  finally {
    busy.value = false
  }
}
const vote = () => choice.value && question.value && run({ do: 'vote', question: question.value.id, option: choice.value })
const settle = (option: string) => question.value && run({ do: 'settle', question: question.value.id, option }).then(ok => ok && dlg.value?.close())
const withdraw = () => question.value && run({ do: 'withdraw', question: question.value.id })

/* Surprise (D180): the clue the guest of honour sees while this stop is sealed, and opening it early */
const surprise = computed(() => props.view.surprise)
const clue = ref(surprise.value?.clues[props.stop.product] ?? '')
const openedEarly = computed(() => !!surprise.value && (surprise.value.opened.includes('all') || surprise.value.opened.includes(props.stop.product)))
const saveClue = () => run({ do: 'clue', stop: props.stop.product, clue: clue.value })
const openNow = () => run({ do: 'open', stop: props.stop.product })

/* Comments */
const text = ref('')
async function comment() {
  if (!text.value.trim()) return
  if (await run({ do: 'comment', target: question.value ? `question:${question.value.id}` : `stop:${props.stop.product}`, body: text.value })) text.value = ''
}
const uncomment = (id: string) => run({ do: 'uncomment', comment: id })

/* Ask the group (organisers) */
const asking = ref(false)
const kind = ref<'time' | 'swap' | 'keep'>('time')
const times = ref<string[]>([])
const freeTimes = ref(['', ''])
const picks = ref<string[]>([])
const closes = ref('')
interface Option { slug: string, name: string, kind: string | null, partnerName: string | null, guestPricePesewas: number | null, priceFrom?: boolean }
const others = ref<Option[]>([])
async function startAsking() {
  asking.value = true
  times.value = []
  const list = await $fetch<Option[]>('/api/experiences').catch(() => [] as Option[])
  const mine = list.find(o => o.slug === props.stop.product)
  others.value = list.filter(o => o.slug !== props.stop.product && (!mine?.kind || o.kind === mine.kind) && !props.view.plan.stops.some(s => s.product === o.slug)).slice(0, 12)
}
/** The partner runs set times: only those with room can be voted on (#734) */
const setTimes = computed(() => props.stop.startTimes.length + props.stop.fullTimes.length >= 2)
async function ask() {
  const body: Record<string, unknown> = { do: 'ask', stop: props.stop.product, kind: kind.value }
  if (kind.value === 'time') body.times = setTimes.value ? times.value : freeTimes.value.filter(Boolean)
  if (kind.value === 'swap') body.products = picks.value
  if (closes.value) body.closesAt = new Date(closes.value).toISOString()
  if (await run(body)) asking.value = false
}
</script>

<template>
  <dialog ref="dlg" class="g-sheet" aria-labelledby="g-stop-h" @close="emit('close')" @click.self="dlg?.close()">
    <div class="p-5">
      <p class="text-[0.8125rem] font-bold text-ds-ink-muted">{{ stop.time }}</p>
      <h2 id="g-stop-h" class="font-heading text-xl font-extrabold">{{ stop.label }}</h2>

      <!-- The question on this stop -->
      <section v-if="question" class="mt-4">
        <p class="g-label">{{ question.open ? 'The group is choosing' : 'Voting has closed' }}<template v-if="closesWords && question.open"> · closes {{ closesWords }}</template></p>
        <p class="mt-1 text-lg font-extrabold">{{ question.prompt }}</p>
        <fieldset class="mt-3 space-y-2" :disabled="!me || !question.open || busy">
          <legend class="sr-only">Your vote</legend>
          <label v-for="o in question.options" :key="o.id" class="g-opt" :class="{ win: question.leading === o.id }">
            <input v-model="choice" type="radio" name="g-vote" :value="o.id">
            <span class="flex-1">{{ o.label }}<span v-if="question.leading === o.id" class="g-pill ml-2">Leading</span></span>
            <span class="g-faces" :aria-label="o.voters.length ? `${o.voters.length} voted: ${o.voters.map(nameOf).join(', ')}` : 'No votes yet'">
              <span v-for="v in o.voters.slice(0, 5)" :key="v" class="g-face" aria-hidden="true">{{ faceOf(v) }}</span>
              <b aria-hidden="true">{{ o.voters.length }}</b>
            </span>
          </label>
          <label class="g-opt">
            <input v-model="choice" type="radio" name="g-vote" value="either">
            <span class="flex-1">Either is fine</span>
            <b>{{ question.either.length }}</b>
          </label>
        </fieldset>
        <button v-if="me && question.open" type="button" class="g-btn mt-3 w-full" :disabled="!choice || busy || choice === question.mine" @click="vote">{{ question.mine && choice === question.mine ? 'Your vote is in' : 'Vote' }}</button>
        <button v-else-if="!me" type="button" class="g-btn mt-3 w-full" @click="emit('join')">Join to vote</button>
        <template v-if="me?.organiser">
          <p class="mt-4 text-sm font-bold">Settle it for the group</p>
          <div class="mt-2 flex flex-wrap gap-2">
            <button v-for="o in question.options" :key="o.id" type="button" class="g-chip" :disabled="busy" @click="settle(o.id)">{{ o.label }}</button>
          </div>
          <button type="button" class="mt-2 text-sm font-semibold underline" :disabled="busy" @click="withdraw">Take the question back</button>
        </template>
        <p v-else class="mt-2 text-[0.8125rem] text-ds-ink-muted">The organisers decide; your vote tells them what you'd like. You can change it until they settle it.</p>
      </section>

      <!-- Organisers: ask about this stop -->
      <section v-else-if="me?.organiser && !view.booked" class="mt-4">
        <button v-if="!asking" type="button" class="g-btn w-full" @click="startAsking">Ask the group about this</button>
        <form v-else class="space-y-3" @submit.prevent="ask">
          <fieldset class="space-y-2">
            <legend class="text-sm font-bold">What should they decide?</legend>
            <label class="g-opt"><input v-model="kind" type="radio" value="time"><span>What time</span></label>
            <label class="g-opt"><input v-model="kind" type="radio" value="swap"><span>This or something else</span></label>
            <label class="g-opt"><input v-model="kind" type="radio" value="keep"><span>Keep it or skip it</span></label>
          </fieldset>
          <fieldset v-if="kind === 'time'" class="space-y-2">
            <legend class="text-sm font-bold">Times to choose from (2 to 4)</legend>
            <template v-if="setTimes">
              <label v-for="t in stop.startTimes.slice(0, 6)" :key="t" class="g-opt"><input v-model="times" type="checkbox" :value="t"><span>{{ t }}</span></label>
              <p v-if="stop.fullTimes.length" class="text-sm text-ds-ink-muted">No room for all of you at {{ stop.fullTimes.join(' or ') }}.{{ stop.startTimes.length === 1 ? ' That leaves one time, so there is nothing to vote on.' : '' }}</p>
            </template>
            <template v-else>
              <label v-for="(_, i) in freeTimes" :key="i" class="g-field">Time {{ i + 1 }}<input v-model="freeTimes[i]" type="time" step="900"></label>
              <button v-if="freeTimes.length < 4" type="button" class="text-sm font-semibold underline" @click="freeTimes.push('')">Add a time</button>
            </template>
          </fieldset>
          <fieldset v-if="kind === 'swap'" class="space-y-2">
            <legend class="text-sm font-bold">Put up to 3 against it</legend>
            <p v-if="!others.length" class="text-sm text-ds-ink-muted">Nothing like it is on sale yet.</p>
            <label v-for="o in others" :key="o.slug" class="g-opt"><input v-model="picks" type="checkbox" :value="o.slug" :disabled="picks.length >= 3 && !picks.includes(o.slug)"><span class="flex-1">{{ o.name }}<span class="block text-[0.8125rem] text-ds-ink-muted">{{ o.partnerName }}<template v-if="o.guestPricePesewas">, {{ o.priceFrom ? 'from ' : '' }}{{ formatCedis(o.guestPricePesewas) }}</template></span></span></label>
          </fieldset>
          <label class="g-field">Close the vote (optional)<input v-model="closes" type="datetime-local"></label>
          <button type="submit" class="g-btn w-full" :disabled="busy || (kind === 'time' && setTimes && stop.startTimes.length < 2)">Ask the group</button>
          <button type="button" class="w-full text-sm font-semibold underline" @click="asking = false">Cancel</button>
        </form>
      </section>

      <!-- Surprise: the clue and opening early (organisers, D180) -->
      <section v-if="surprise && me?.organiser" class="mt-5" aria-labelledby="g-clue-h">
        <h3 id="g-clue-h" class="g-label">For {{ surprise.forName }}</h3>
        <form class="mt-2 flex gap-2" @submit.prevent="saveClue">
          <label class="sr-only" for="g-clue">Clue while it's sealed</label>
          <input id="g-clue" v-model="clue" class="g-input" :maxlength="SURPRISE_CLUE_MAX" :placeholder="`A clue for ${surprise.forName}`" autocomplete="off">
          <button type="submit" class="g-chip" :disabled="busy">Save</button>
        </form>
        <p class="mt-1 text-[0.8125rem] text-ds-ink-muted">Shown while it's sealed. Keep it vague.</p>
        <p v-if="openedEarly" class="mt-2 text-sm font-bold">Open for {{ surprise.forName }}.</p>
        <button v-else type="button" class="g-chip mt-2" :disabled="busy" @click="openNow">Open it for {{ surprise.forName }} now</button>
      </section>

      <!-- Comments -->
      <section class="mt-5">
        <h3 class="g-label">{{ comments.length ? `${comments.length} comment${comments.length > 1 ? 's' : ''}` : 'Comments' }}</h3>
        <ul class="mt-2 space-y-2.5">
          <li v-for="c in comments" :key="c.id" class="flex items-start gap-2">
            <span class="g-face" aria-hidden="true">{{ c.memberId ? faceOf(c.memberId) : '?' }}</span>
            <div class="min-w-0 flex-1">
              <p class="text-xs font-extrabold">{{ c.firstName }}</p>
              <p class="g-bub">{{ c.body }}</p>
              <button v-if="me && (c.memberId === me.id || me.organiser)" type="button" class="mt-0.5 text-xs font-semibold text-ds-ink-muted underline" :disabled="busy" @click="uncomment(c.id)">Take it back</button>
            </div>
          </li>
        </ul>
        <form v-if="me" class="mt-3 flex gap-2" @submit.prevent="comment">
          <label class="sr-only" for="g-comment">Add a comment</label>
          <input id="g-comment" v-model="text" class="g-input" maxlength="500" placeholder="Add a comment" autocomplete="off">
          <button type="submit" class="g-chip" :disabled="busy || !text.trim()">Send</button>
        </form>
        <p v-else class="mt-2 text-sm text-ds-ink-muted">Join to comment.</p>
      </section>

      <p v-if="error" class="mt-3 text-sm font-semibold text-ds-danger" role="alert">{{ error }}</p>
      <button type="button" class="mt-5 w-full text-sm font-semibold text-ds-ink-muted underline" @click="dlg?.close()">Done</button>
    </div>
  </dialog>
</template>

<style scoped>
.g-sheet { width: 100%; max-width: 28rem; max-height: 92vh; margin: auto auto 0; padding: 0; border: 0; border-radius: 24px 24px 0 0; background: #fff; color: var(--ds-ink); overflow-y: auto; }
@media (min-width: 640px) { .g-sheet { margin: auto; border-radius: 24px; } }
.g-sheet::backdrop { background: rgb(34 34 34 / 0.4); }
.g-label { font-size: 0.75rem; font-weight: 800; letter-spacing: 0.03em; text-transform: uppercase; color: var(--ds-ink-muted); }
.g-opt { display: flex; align-items: center; gap: 0.625rem; min-height: 48px; padding: 0.5rem 0.75rem; border: 1px solid var(--ds-line); border-radius: 14px; font-size: 0.9375rem; }
.g-opt.win { border: 2px solid var(--theme-accent, var(--ds-ink)); }
.g-opt input { width: 1.25rem; height: 1.25rem; accent-color: var(--theme-accent, var(--ds-ink)); }
.g-pill { display: inline-block; padding: 1px 8px; border-radius: 999px; background: var(--theme-accent, var(--ds-ink)); color: var(--theme-accent-ink, #fff); font-size: 0.75rem; font-weight: 700; }
.g-faces { display: inline-flex; align-items: center; gap: 0.25rem; }
.g-face { display: inline-grid; place-items: center; flex: none; width: 1.75rem; height: 1.75rem; border-radius: 50%; background: var(--ds-surface-tint); color: var(--ds-ink); font-size: 0.6875rem; font-weight: 800; }
.g-faces .g-face + .g-face { margin-left: -0.5rem; box-shadow: 0 0 0 2px #fff; }
.g-btn { min-height: 52px; border-radius: 999px; background: var(--theme-accent, var(--ds-primary)); color: var(--theme-accent-ink, #fff); font-weight: 800; }
.g-btn:disabled { opacity: 0.55; }
.g-chip { min-height: 44px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-size: 0.875rem; font-weight: 700; color: var(--ds-ink); }
.g-bub { margin-top: 0.125rem; padding: 0.5rem 0.75rem; border-radius: 4px 16px 16px 16px; background: var(--ds-surface-muted); font-size: 0.875rem; line-height: 1.4; overflow-wrap: anywhere; }
.g-input { flex: 1; min-width: 0; min-height: 44px; padding: 0 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; color: var(--ds-ink); }
.g-field { display: flex; flex-direction: column; gap: 0.375rem; font-size: 0.875rem; font-weight: 700; }
.g-field input { min-height: 44px; padding: 0 0.75rem; border: 1px solid var(--ds-line-strong); border-radius: 12px; font-weight: 400; }
button:focus-visible, input:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
