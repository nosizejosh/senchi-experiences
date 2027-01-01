<script setup lang="ts">
/**
 * A hunt while it's on and once it's over (#934, D383; canvas "Go hunts,
 * chosen"): one hunt, two views a player switches between. Hunt is the place
 * drawn from above filling with flags; Leaderboard is each team's string of
 * finds. Both count the same way: most finds when it ends, level teams by who
 * got there first. The drawing shows finds, never where anyone is.
 */
import { flagWords, resultWords, standings, standingWords } from '../../shared/utils/hunt'
import type { HuntView } from '../../server/utils/huntData'

const props = defineProps<{ view: HuntView }>()
const emit = defineEmits<{ film: [] }>()
const shown = defineModel<'hunt' | 'board'>('shown', { required: true })

const over = computed(() => props.view.state === 'over')
const order = computed(() => standings(props.view.teams))
const mine = computed(() => props.view.me.team)
const time = (iso: string) => iso.slice(11, 16)
const holders = (id: string) => props.view.teams.filter(t => t.finds.some(f => f.treasure === id))
const open = computed(() => props.view.treasures.filter(t => !holders(t.id).length).length)
const headline = computed(() => over.value ? resultWords(order.value, mine.value) : shown.value === 'hunt' ? flagWords(open.value, props.view.total) : standingWords(order.value, mine.value))
const flagsOf = (id: string) => holders(id).map(t => t.id === mine.value ? 'you' : t.name)
const listWords = (n: string[]) => n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : n[0] ?? ''

/* A clip (#1337): once their team has a flag, and at the end; nothing at all on a phone that can't make one */
const camera = ref(false)
onMounted(() => { camera.value = 'mediaDevices' in navigator && typeof MediaRecorder !== 'undefined' })
const films = computed(() => camera.value && !!mine.value && (over.value || count.value > 0))

const picked = ref<string | null>(null)
const pick = computed(() => props.view.treasures.find(t => t.id === picked.value) ?? null)
const count = computed(() => props.view.teams.find(t => t.id === mine.value)?.finds.length ?? 0)
</script>

<template>
  <div>
    <div role="group" aria-label="View" class="views">
      <button type="button" :aria-pressed="shown === 'hunt'" @click="shown = 'hunt'">Hunt</button>
      <button type="button" :aria-pressed="shown === 'board'" @click="shown = 'board'">Leaderboard</button>
    </div>

    <h2 class="mt-4 font-heading text-2xl leading-tight">{{ headline }}</h2>
    <p v-if="over" class="mt-1.5">Most finds when it ended; level teams go by who got there first.</p>
    <p v-else-if="shown === 'board' || !mine" class="mt-1.5">Most finds at {{ time(view.endsAt) }} wins. Level teams go by who got there first.</p>
    <!-- A spot tapped says itself here, above the map, where a thumb and the bar below don't cover it -->
    <div v-else class="says" role="status">
      <template v-if="pick"><b>{{ pick.found?.name ?? pick.hint }}</b><br>{{ holders(pick.id).length ? `Found by ${listWords(flagsOf(pick.id))}` : 'No flag yet' }}</template>
      <template v-else>You have {{ count }} of {{ view.total }}. Tap a spot for its hint; find its card and your flag goes up.</template>
    </div>
    <p v-if="over && view.prize" class="prize mt-3"><b>The prize:</b> {{ view.prize }}</p>
    <HuntThanks v-if="over && view.sponsor" class="mt-3" :sponsor="view.sponsor" />

    <div v-if="view.crossing || view.keepAway" class="prize mt-3">
      <p v-if="view.crossing"><b>Cross the road only where {{ view.crossing }} stands.</b></p>
      <p v-if="view.keepAway"><b>Keep away from:</b> {{ view.keepAway }}</p>
    </div>

    <ol v-if="shown === 'board' || over" class="mt-4 grid gap-2.5">
      <li v-for="t in order" :key="t.id" class="lane" :class="{ 'is-mine': t.id === mine }">
        <div class="flex items-center gap-3">
          <HuntFlag :idx="t.idx" small />
          <h3 class="min-w-0 flex-1 text-lg font-extrabold">{{ t.name }}<template v-if="t.id === mine"> (you)</template></h3>
          <span class="font-bold">{{ t.finds.length }} of {{ view.total }}</span>
        </div>
        <div class="beads" aria-hidden="true"><i v-for="n in view.total" :key="n" :class="n <= t.finds.length ? `is-${t.idx}` : undefined" /></div>
        <p class="text-sm text-theme-muted">{{ t.finds.length ? `Last find ${time(t.finds.at(-1)!.at)}` : over ? 'None this time' : 'Still looking' }}</p>
      </li>
    </ol>

    <template v-if="shown === 'hunt'">
      <!-- Plain ground: a path drawn here would be one we made up, and people are told to keep to the paths -->
      <div class="ground mt-3">
        <button v-for="t in view.treasures" :key="t.id" type="button" class="spot" :class="{ 'is-picked': picked === t.id }" :style="{ left: `${t.x}%`, top: `${t.y}%` }" :aria-pressed="picked === t.id" :aria-label="`${t.found?.name ?? t.hint}. ${holders(t.id).length ? `Found by ${listWords(flagsOf(t.id))}` : 'No flag yet'}`" @click="picked = picked === t.id ? null : t.id">
          <span v-if="!holders(t.id).length" class="none" aria-hidden="true" />
          <HuntFlag v-for="h in holders(t.id)" v-else :key="h.id" :idx="h.idx" small />
        </button>
        <span class="north" aria-hidden="true">N ↑</span>
      </div>
      <p class="mt-2 text-sm text-theme-muted">Roughly where they are, about {{ view.across }} metres across. It shows finds, never where anyone is.</p>
    </template>

    <section v-if="view.treasures.some(t => t.found)" class="mt-6" aria-labelledby="hunt-stories">
      <h2 id="hunt-stories" class="font-heading text-xl">{{ over ? 'What was hidden' : 'What you found' }}</h2>
      <details v-for="t in view.treasures.filter(x => x.found)" :key="t.id" class="story">
        <summary>{{ t.found!.name }}</summary>
        <p>{{ t.found!.story }}</p>
      </details>
    </section>

    <section v-if="films" class="film mt-6" aria-labelledby="hunt-film">
      <h2 id="hunt-film" class="text-lg font-extrabold">{{ over ? 'Film your team' : 'Film where you found it' }}</h2>
      <p class="mt-1">Up to {{ view.clipSeconds }} seconds, no sound. It stays on your phone until you share it.</p>
      <button type="button" class="film-btn mt-3" @click="emit('film')"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="12" height="10" rx="2" /><path d="M15 11l6-3v8l-6-3z" /></svg>Film a clip</button>
    </section>
  </div>
</template>

<style scoped>
.views { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px; padding: 4px; border-radius: 999px; background: var(--ds-surface-muted); }
.views button { min-height: 44px; border-radius: 999px; font-weight: 800; color: var(--ds-ink); }
.views button[aria-pressed='true'] { background: var(--ds-ink); color: #fff; }
.says { min-height: 3.25rem; margin-top: 0.375rem; }
.ground { position: relative; aspect-ratio: 1; max-height: 44dvh; margin-inline: auto; overflow: hidden; border-radius: var(--ds-radius-l); background: radial-gradient(var(--ds-surface-raised) 2px, transparent 2.5px) 0 0 / 24px 24px var(--ds-calm); }
.spot { position: absolute; display: flex; flex-wrap: wrap; align-content: center; justify-content: center; gap: 1px; min-width: 48px; min-height: 48px; max-width: 72px; transform: translate(-50%, -50%); padding: 4px; border-radius: 24px; }
.none { display: grid; place-items: center; width: 34px; height: 34px; border: 2px dashed var(--ds-ink); border-radius: 50%; background: #fff; font-weight: 800; color: var(--ds-ink); }
.none::before { content: '?'; }
.spot.is-picked { background: rgb(255 255 255 / 0.85); box-shadow: 0 0 0 2px var(--ds-ink); }
.north { position: absolute; top: 0.5rem; right: 0.75rem; font-size: 0.8125rem; font-weight: 700; color: var(--ds-ink); }
.prize { padding: 0.75rem 1rem; border-radius: var(--ds-radius-l); background: var(--ds-surface-tint); }
.lane { padding: 0.875rem 1rem; border: 1px solid var(--ds-line); border-radius: var(--ds-radius-l); }
.lane.is-mine { border-color: transparent; background: var(--ds-calm); }
.lane.is-mine .text-theme-muted { color: var(--ds-ink); }
.beads { display: flex; gap: 6px; margin: 0.625rem 0 0.375rem; }
.beads i { flex: 1 1 0; max-width: 2rem; height: 0.75rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; }
.beads i[class] { border-color: transparent; }
.beads .is-0 { background: var(--ds-sun); } .beads .is-1 { background: var(--ds-lagoon-deep); } .beads .is-2 { background: var(--ds-hibiscus-deep); }
.beads .is-3 { background: var(--ds-ink); } .beads .is-4 { background: var(--ds-mango); } .beads .is-5 { background: var(--ds-focus); }
.film { padding: 0.875rem 1rem 1rem; border-radius: var(--ds-radius-l); background: var(--ds-calm); color: var(--ds-ink); }
.film-btn { display: inline-flex; align-items: center; gap: 0.5rem; min-height: 3rem; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-weight: 700; }
.film-btn svg { width: 1.25rem; height: 1.25rem; fill: none; stroke: currentColor; stroke-width: 2; stroke-linejoin: round; }
.story { border-bottom: 1px solid var(--ds-line); }
.story summary { display: flex; align-items: center; min-height: 48px; font-weight: 700; cursor: pointer; }
.story p { padding-bottom: 0.875rem; }
button:focus-visible, summary:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
