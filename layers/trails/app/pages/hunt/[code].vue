<script setup lang="ts">
/**
 * A group's hunt, /hunt/<the plan's code> (#934, D383, D386), or a public one
 * from a booking's own link, /hunt/<its code and a signature> (#1336): the
 * way in, the lobby, the hunt in its two views, and the result. Only the plan's members see it, by
 * the token this phone kept when they joined the plan, so the server draws
 * the frame and the phone asks for the rest. Looks for changes every 15
 * seconds while on screen, and at the second it starts and ends, by the
 * server's clock. Not indexed.
 */
import { huntError, useHunt } from '../../composables/useHunt'
import { HUNT_ENTRY } from '../../../shared/utils/huntSeats'
import type { HuntAct } from '../../../server/utils/huntData'

definePageMeta({ layout: 'guest', auth: false })
const code = String(useRoute().params.code ?? '')
const byTicket = HUNT_ENTRY.test(code)
if (!byTicket && !GROUP_CODE.test(code)) throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })
useThemeSkin(null)
const appName = useSiteBrand().name
const { view, entry, why, now, act: send, join, look, sharedClip } = useHunt(code)
const name = byTicket ? 'Your hunt' : 'Your group\'s hunt'
useSeoMeta({ title: () => `${view.value?.title ?? entry.value?.title ?? name} · ${appName}`, description: byTicket ? 'A treasure hunt on foot, by the ticket.' : 'A treasure hunt for your group, on foot.', robots: 'noindex, nofollow' })
useHead({ titleTemplate: null, ...(byTicket ? { meta: [{ name: 'referrer', content: 'no-referrer' }] } : {}) })

const shown = ref<'hunt' | 'board'>('hunt')
const playing = computed(() => view.value?.state === 'over' || (view.value?.state === 'on' && !!view.value.me.team && view.value.me.ready))
const longDay = (iso: string) => formatDate(new Date(iso), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const time = (iso: string) => iso.slice(11, 16)
/* The wait runs out between two looks at the server */
const waiting = computed(() => { const n = view.value?.nextFindAt; return n && Date.parse(n) > now.value ? time(n) : null })

const busy = ref(false)
const typing = ref(false)
const filming = ref(false)
async function film() {
  // Loaded first, so that a tap with no signal says so
  if (await import('../../components/HuntFilm.vue').catch(() => null)) filming.value = true
  else useGuestToast().add('The camera didn\'t load. Try again with a signal.')
}
const team = computed(() => view.value?.teams.find(t => t.id === view.value!.me.team)?.name ?? '')
const refused = ref('')
const found = ref<string | null>(null)
async function act(a: HuntAct) {
  if (busy.value) return
  busy.value = true
  refused.value = ''
  try {
    const r = await send(a)
    if (r.found) found.value = r.found
  }
  catch (e) {
    if (a.do === 'word') refused.value = huntError(e)
    else useGuestToast().add(huntError(e))
    await look(true)
  }
  busy.value = false
}
function openCard() {
  found.value = null
  refused.value = ''
  typing.value = true
}
</script>

<template>
  <article class="mx-auto max-w-xl px-4 pt-5" :class="playing && view?.state === 'on' ? 'pb-48' : 'pb-16'">
    <p v-if="!byTicket" class="text-sm"><NuxtLink :to="`/g/${code}`" class="underline">Back to your plan</NuxtLink></p>
    <h1 class="mt-1 font-heading text-3xl leading-tight">{{ view?.title ?? entry?.title ?? name }}</h1>

    <template v-if="view">
      <p v-if="view.state === 'on'" class="mt-1 font-bold">Ends at {{ time(view.endsAt) }}</p>
      <p v-else class="mt-1.5">{{ longDay(view.startsAt) }}, {{ time(view.startsAt) }} to {{ time(view.endsAt) }}. {{ view.total }} treasures, on foot.</p>
      <p v-if="view.state === 'off'" class="off mt-4" role="status"><b>This hunt was called off.</b> {{ view.stoppedReason }}</p>
      <HuntPlay v-else-if="playing" v-model:shown="shown" class="mt-4" :view="view" @film="film" />
      <HuntLobby v-else class="mt-4" :view="view" :now="now" :busy="busy" :link="byTicket ? `/hunt/${code}` : undefined" @act="act" />

      <section v-if="view.marshals.length && !(playing && view.state === 'on')" class="mt-7" aria-labelledby="hunt-help">
        <h2 id="hunt-help" class="text-xl font-extrabold">Who to call</h2>
        <p v-for="m in view.marshals" :key="m.phone" class="mt-1"><a class="call" :href="`tel:${m.phone}`">Call {{ m.name }}, your marshal</a></p>
      </section>

      <div v-if="playing && view.state === 'on'" class="dock">
        <div class="mx-auto max-w-xl px-4">
          <button type="button" class="main" :disabled="!!waiting" @click="openCard">{{ waiting ? `Your next find counts from ${waiting}` : 'I found a card' }}</button>
          <p class="mt-1 flex flex-wrap items-center justify-center gap-x-4"><a v-for="m in view.marshals" :key="m.phone" class="call" :href="`tel:${m.phone}`">Call {{ m.name }}{{ view.marshals.length > 1 ? '' : ', your marshal' }}</a></p>
        </div>
      </div>
      <LazyHuntWordSheet v-if="typing" :view="view" :busy="busy" :refused="refused" :found="found" @word="w => act({ do: 'word', word: w })" @close="typing = false" />
      <LazyHuntFilm v-if="filming" :title="view.title" :team="team" :seconds="view.clipSeconds" @shared="sharedClip" @close="filming = false" />
    </template>

    <LazyHuntJoin v-else-if="entry" :entry="entry" :join="join" />
    <p v-else-if="why === 'join'" class="off mt-4">Only the people in the plan can see its hunt. <NuxtLink class="font-bold underline" :to="`/g/${code}`">Open the plan and join it</NuxtLink>, then come back.</p>
    <p v-else-if="why === 'none'" class="off mt-4">{{ byTicket ? 'This link opens no hunt.' : 'This plan has no hunt.' }} If you were told there is one, ask whoever sent you here.</p>
    <p v-else-if="why === 'lost'" class="off mt-4" role="alert">I can't reach the hunt. Check your signal; I'll keep trying.</p>
    <p v-else class="mt-4 text-theme-muted" role="status">Getting your hunt…</p>
  </article>
</template>

<style scoped>
.off { padding: 1rem 1.125rem; border-radius: var(--ds-radius-l); background: var(--ds-surface-tint); color: var(--ds-ink); }
.dock { position: fixed; left: 0; right: 0; bottom: 0; z-index: 20; padding: 0.875rem 0 calc(0.5rem + env(safe-area-inset-bottom)); border-top: 1px solid var(--ds-line); background: var(--ds-surface-raised); }
.main { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 52px; border-radius: 999px; background: var(--ds-primary); color: var(--ds-on-primary); font-weight: 800; }
.main:disabled { background: var(--ds-surface-muted); color: var(--ds-ink-muted); }
.call { display: flex; align-items: center; width: fit-content; min-height: 48px; font-weight: 700; text-decoration: underline; }
button:focus-visible, a:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
