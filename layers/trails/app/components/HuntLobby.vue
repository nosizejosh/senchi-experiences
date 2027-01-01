<script setup lang="ts">
/**
 * Before a hunt starts, and for anyone not ready once it has (#934; canvas
 * "Go hunt: the lobby"): the countdown on the server's clock, the teams, and
 * the safety lines each person says yes to. A tap on a team joins it; an
 * organiser can put someone in one. No forms beyond that. In a hunt by the
 * ticket (#1336) everyone has a team already, and strangers are numbers.
 */
import { huntCountdown } from '../../shared/utils/hunt'
import type { HuntAct, HuntView } from '../../server/utils/huntData'

const props = defineProps<{ view: HuntView, /** The server's time now, ticking */ now: number, busy: boolean, /** The booking's own link, for friends still to come */ link?: string }>()
const emit = defineEmits<{ act: [HuntAct] }>()

const team = computed(() => props.view.teams.find(t => t.id === props.view.me.team) ?? null)
const others = computed(() => props.view.teams.filter(t => t.id !== props.view.me.team))
const readyWords = computed(() => {
  const p = team.value?.people ?? []
  const n = p.filter(x => x.ready).length
  return n === p.length ? 'Your whole team is ready' : `${n} of ${p.length} in your team ${n === 1 ? 'is' : 'are'} ready`
})
const yes = ref<boolean[]>(props.view.safety.map(() => false))
const all = computed(() => yes.value.every(Boolean))

const naming = ref(false)
const name = ref('')
function rename() {
  name.value = team.value?.name ?? ''
  naming.value = true
  nextTick(() => document.getElementById('hunt-name')?.focus())
}
/* Closes once the name came back changed; a refusal leaves what was typed */
watch(() => team.value?.name, () => { naming.value = false })
const full = (t: HuntView['teams'][number]) => t.here + t.coming >= props.view.teamPeople
const inIt = (t: HuntView['teams'][number]) => [t.here ? `${t.here} here` : '', t.coming ? `${t.coming} on the way` : ''].filter(Boolean).join(', ') || 'Nobody yet'
const shareLink = () => `${location.origin}${props.link}`
/** The team an organiser has chosen for someone; it moves them only on the button, so arrowing through the list moves nobody */
const to = reactive<Record<string, string>>({})
const canMove = computed(() => props.view.me.organiser && props.view.state === 'soon')
</script>

<template>
  <div>
    <div v-if="view.state === 'soon'" class="count">
      <p class="font-bold">Everyone starts together in</p>
      <p class="clock" role="timer">{{ huntCountdown(Date.parse(view.startsAt) - now) }}</p>
      <p class="text-sm">The clock is mine, not your phone's, so nobody gets a head start.</p>
    </div>
    <p v-else class="count font-bold">It has started. {{ view.me.team ? 'Say yes below and you\'re in.' : 'Pick your team and you\'re in.' }}</p>

    <HuntThanks v-if="view.sponsor" class="mt-4" :sponsor="view.sponsor" />

    <template v-if="team">
      <section class="card mt-5">
        <div class="flex items-center gap-3">
          <HuntFlag :idx="team.idx" />
          <h2 class="min-w-0 flex-1 text-xl font-extrabold">{{ team.name }}</h2>
          <button v-if="!naming" type="button" class="quiet" @click="rename">Rename</button>
        </div>
        <form v-if="naming" class="mt-3 flex gap-2" @submit.prevent="emit('act', { do: 'name', name })">
          <label class="sr-only" for="hunt-name">Your team's name</label>
          <input id="hunt-name" v-model="name" class="field min-w-0 flex-1" maxlength="24" autocomplete="off">
          <button type="submit" class="small" :disabled="busy">Save</button>
        </form>
        <p v-if="view.open && view.me.together" class="mt-2">{{ view.me.alone ? 'You came on your own, so you\'re on a team with room.' : 'You\'re with the friends on your booking.' }}</p>
        <ul class="mt-2">
          <li v-for="p in team.people" :key="p.id" class="row">
            <span class="face" aria-hidden="true">{{ p.face }}</span>
            <span class="min-w-0 flex-1 font-bold">{{ p.id === view.me.id ? 'You' : p.firstName }}</span>
            <span class="text-sm text-theme-muted">{{ p.ready ? 'Ready' : 'Not yet' }}</span>
          </li>
          <li v-if="view.open && team.coming" class="row">
            <span class="face is-free" aria-hidden="true" />
            <span class="min-w-0 flex-1 font-bold">{{ team.coming }} on the way</span>
            <ShareButton v-if="view.me.coming && link" label="Send the link" :title="view.title" :text="`Your place in ${view.title}:`" :url="shareLink" />
          </li>
        </ul>
      </section>

      <section v-if="!view.me.ready" class="mt-6" aria-labelledby="hunt-safe">
        <h2 id="hunt-safe" class="text-xl font-extrabold">Say yes to these to start</h2>
        <label v-for="(line, i) in view.safety" :key="line" class="yes"><input v-model="yes[i]" type="checkbox"><span>{{ line }}</span></label>
        <p v-if="view.crossing" class="note mt-3"><b>There is a road or a drive to cross.</b> Cross only where {{ view.crossing }} stands, and when they say so.</p>
        <p v-if="view.keepAway" class="note mt-3"><b>Keep away from:</b> {{ view.keepAway }}</p>
        <button type="button" class="main mt-4" :disabled="!all || busy" @click="emit('act', { do: 'ready', yes: yes.length })">I'm ready</button>
      </section>
      <div v-else class="note mt-5" role="status">
        <p><b>You're ready.</b> {{ readyWords }}.</p>
        <p v-if="view.crossing">Cross the road only where {{ view.crossing }} stands.</p>
        <p v-if="view.keepAway"><b>Keep away from:</b> {{ view.keepAway }}</p>
      </div>
    </template>

    <section class="mt-7" aria-labelledby="hunt-teams">
      <h2 id="hunt-teams" class="text-xl font-extrabold">{{ team ? 'The others' : 'Which team are you in?' }}</h2>
      <p v-if="view.open && view.state === 'soon'" class="text-sm text-theme-muted">You can change team until the start.</p>
      <ul class="mt-2 grid gap-2.5">
        <li v-for="t in others" :key="t.id" class="card flex items-center gap-3">
          <HuntFlag :idx="t.idx" />
          <div class="min-w-0 flex-1">
            <h3 class="font-extrabold">{{ t.name }}</h3>
            <p class="text-sm text-theme-muted">{{ view.open ? inIt(t) : t.people.length ? t.people.map(p => p.firstName).join(', ') : 'Nobody yet' }}</p>
          </div>
          <button v-if="view.state === 'soon' || !team" type="button" class="small" :disabled="busy || full(t)" :aria-label="full(t) ? `${t.name} is full` : `Join ${t.name}`" @click="emit('act', { do: 'team', team: t.id })">{{ full(t) ? 'Full' : 'Join' }}</button>
        </li>
      </ul>
    </section>

    <section v-if="view.waiting.length" class="mt-6" aria-labelledby="hunt-waiting">
      <h2 id="hunt-waiting" class="text-xl font-extrabold">In no team yet</h2>
      <ul class="mt-1">
        <li v-for="p in view.waiting" :key="p.id" class="row">
          <span class="face" aria-hidden="true">{{ p.face }}</span>
          <span class="min-w-0 flex-1 font-bold">{{ p.id === view.me.id ? 'You' : p.firstName }}</span>
          <template v-if="canMove && p.id !== view.me.id">
            <label class="sr-only" :for="`to-${p.id}`">Put {{ p.firstName }} in a team</label>
            <select :id="`to-${p.id}`" v-model="to[p.id]" class="field min-w-0" :disabled="busy">
              <option :value="undefined">Choose a team</option>
              <option v-for="t in view.teams.filter(x => !full(x))" :key="t.id" :value="t.id">{{ t.name }}</option>
            </select>
            <button type="button" class="small" :disabled="busy || !to[p.id]" :aria-label="`Put ${p.firstName} in the team`" @click="emit('act', { do: 'move', member: p.id, team: to[p.id]! })">Put in</button>
          </template>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.count { padding: 1rem 1.125rem; border-radius: var(--ds-radius-l); background: var(--ds-calm); color: var(--ds-ink); }
.clock { font-size: 3rem; line-height: 1.1; font-weight: 800; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.card { padding: 0.875rem 1rem; border: 1px solid var(--ds-line); border-radius: var(--ds-radius-l); }
.row { display: flex; align-items: center; gap: 0.75rem; min-height: 48px; border-top: 1px solid var(--ds-line); }
.face { display: grid; flex: none; place-items: center; width: 2rem; height: 2rem; border-radius: 50%; background: var(--ds-surface-tint); font-size: 0.75rem; font-weight: 800; }
.face.is-free { border: 2px dashed var(--ds-line-strong); background: none; }
.yes { display: flex; align-items: center; gap: 0.75rem; min-height: 52px; border-bottom: 1px solid var(--ds-line); font-size: 1rem; }
.yes input { flex: none; width: 1.5rem; height: 1.5rem; accent-color: var(--ds-lagoon-deep); }
.note { padding: 0.75rem 1rem; border-radius: var(--ds-radius-l); background: var(--ds-surface-tint); }
.main { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 52px; border-radius: 999px; background: var(--ds-primary); color: var(--ds-on-primary); font-weight: 800; }
.main:disabled { background: var(--ds-surface-muted); color: var(--ds-ink-muted); }
.small { flex: none; min-height: 44px; padding: 0 1.125rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; color: var(--ds-ink); font-weight: 700; }
.small:disabled { border-color: var(--ds-line); color: var(--ds-ink-muted); }
.quiet { min-height: 44px; padding: 0 0.5rem; font-weight: 700; text-decoration: underline; }
.field { min-height: 44px; padding: 0 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-m); background: #fff; font-size: 1rem; color: var(--ds-ink); }
button:focus-visible, input:focus-visible, select:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
