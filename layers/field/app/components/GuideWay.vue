<script setup lang="ts">
/**
 * The way into an area's guide (#1128, D514, canvas row "The guide"): what do
 * you feel like, answered by kind, by voice or by typing, then what I know of
 * and how far I've got with each. The map and both sheets load when opened.
 * What was asked is in the address, so a link, Back and a reload all keep it,
 * and it works before the page's script has come.
 */
import type { Component } from 'vue'
import { guideAreaPath, guideFound, guidePath, guideStepLine, guideWho, placesWords, readGuideAsk, type GuideArea, type GuideAsk, type GuideCard } from '../../shared/utils/guide'

const props = defineProps<{ area: GuideArea }>()
const route = useRoute()
const offline = useGuideSignal()

const ask = computed(() => readGuideAsk(route.query, props.area))
const found = computed(() => guideFound(props.area, ask.value))
const { earliest, latest } = useBookableDays()
/** The day and how many they said, for a place that joins a day */
const on = computed(() => typeof route.query.on === 'string' && isIsoDate(route.query.on) && route.query.on >= earliest.value && route.query.on <= latest.value ? route.query.on : null)
const people = computed(() => { const n = Number(route.query.for); return Number.isInteger(n) && n > 0 && n <= 50 ? n : null })
const dayWords = (o: Intl.DateTimeFormatOptions) => on.value ? formatDate(new Date(`${on.value}T00:00:00Z`), { ...o, timeZone: 'UTC' }) : ''
const chips = computed(() => [
  ask.value.what ? ask.value.what[0]!.toUpperCase() + ask.value.what.slice(1) : null,
  `Near ${props.area.near}`,
  on.value ? dayWords({ weekday: 'long', day: 'numeric', month: 'long' }) : null,
  people.value ? guideWho(people.value) : null
].filter((c): c is string => !!c))
const heard = computed(() => !!(ask.value.what || on.value || people.value))
/** The day and how many stay as they choose another kind; the same kind again shows everything */
const kindLink = (key: string) => ({ query: { ...(ask.value.kind === key && !ask.value.what ? {} : { kind: key }), ...(on.value ? { on: on.value } : {}), ...(people.value ? { for: people.value } : {}) }, hash: '#found' })
const joinLink = (p: GuideCard) => `${props.area.plan}&with=${p.book}${on.value ? `&date=${on.value}` : ''}${people.value ? `&guests=${people.value}` : ''}`

/* Tell me when: its sheet comes once the page is idle, so it is here with no signal too */
const tellSheet = shallowRef<Component | null>(null)
const telling = ref<GuideCard | null>(null)
const loadTell = async () => { tellSheet.value ??= markRaw((await import('./GuideTellSheet.vue')).default) }
onNuxtReady(() => { if (props.area.places.some(p => !p.bookable)) void loadTell().catch(() => {}) })
function tell(p: GuideCard) {
  telling.value = p
  void loadTell().catch(() => { telling.value = null })
}
const ready = (near: GuideCard) => props.area.places.filter(p => p.bookable).sort((a, b) => Number(b.town === near.town) - Number(a.town === near.town)).slice(0, 2)

const talking = ref(false)
const said = ref('')
const go = (h: GuideAsk & { on: string | null, for: number | null }) => navigateTo({ query: Object.fromEntries(Object.entries(h).filter(([, v]) => v)) as Record<string, string>, hash: '#found' })

/* The map: asked for with the tap, and said so when it can't come */
const map = shallowRef<Component | null>(null)
const mapState = ref<'shut' | 'loading' | 'open' | 'failed'>('shut')
async function openMap() {
  mapState.value = 'loading'
  try {
    map.value = markRaw((await import('./GuideMap.vue')).default)
    mapState.value = 'open'
  }
  catch { mapState.value = 'failed' }
}
/** For when it can't: the same places under the town each is near */
const byTown = computed(() => {
  const names = [...new Set(found.value.places.map(p => p.town))].sort((a, b) => Number(a === null) - Number(b === null))
  return names.map(name => ({ name: name ? `Near ${name}` : props.area.name, places: found.value.places.filter(p => p.town === name) }))
})
</script>

<template>
  <div class="text-ds-ink">
    <GuideOffline :offline="offline" :read-at="area.readAt" />
    <div class="mx-auto flex max-w-2xl flex-col gap-6 px-4 pt-5">
      <template v-if="area.places.length">
        <h1 class="font-heading way-h">What do you feel like near {{ area.near }}?</h1>
        <ul class="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="Choose one">
          <li v-for="(k, i) in area.kinds" :key="k.key">
            <NuxtLink :to="kindLink(k.key)" replace class="tile" :class="[i % 4 === 0 || i % 4 === 3 ? 'bg-ds-calm' : 'bg-ds-surface-tint', { 'is-on': ask.kind === k.key }]" :aria-current="ask.kind === k.key ? 'true' : undefined">
              <span class="text-lg font-bold leading-tight">{{ k.name }}</span><span class="text-sm font-semibold">{{ k.places }} {{ k.places === 1 ? 'place' : 'places' }}</span>
            </NuxtLink>
          </li>
        </ul>
        <div v-if="heard">
          <p id="heard-h" class="text-sm font-semibold text-ds-ink-muted">What I heard. Tap to change.</p>
          <ul class="mt-2 flex flex-wrap gap-2" aria-labelledby="heard-h"><li v-for="c in chips" :key="c"><button type="button" class="chip" aria-haspopup="dialog" @click="talking = true">{{ c }}</button></li></ul>
        </div>

        <section id="found" class="flex scroll-mt-24 flex-col gap-3" aria-labelledby="found-h">
          <div role="status">
            <h2 id="found-h" class="font-heading way-h2">{{ found.line }}</h2>
            <p v-if="found.note" class="mt-2">{{ found.note }}</p>
          </div>
          <ul v-if="found.none" class="border-b border-ds-line"><li v-for="p in found.places" :key="p.slug"><GuideRow :place="p" /></li></ul>
          <template v-else>
            <button v-if="mapState === 'shut' || mapState === 'loading'" type="button" class="map-open" :aria-busy="mapState === 'loading'" @click="openMap">{{ mapState === 'loading' ? 'Opening the map…' : found.places.length === 1 ? 'Show it on the map' : 'Show them on the map' }}</button>
            <component :is="map" v-if="mapState === 'open' && map" :area="area" :places="found.places" @tell="tell" />
            <template v-else-if="mapState === 'failed'">
              <div role="status" class="flex min-h-60 flex-col items-center justify-center gap-2 rounded-ds-xl bg-ds-surface-muted px-8 py-6 text-center">
                <h2 class="font-heading text-xl font-bold">The map didn't load</h2>
                <p class="text-ds-ink-muted">It needs a signal the first time you open it.</p>
                <button type="button" class="quiet mt-2 px-5" @click="openMap">Try again</button>
              </div>
              <h2 class="font-heading way-h2 mt-3">The same places, town by town</h2>
              <section v-for="t in byTown" :key="t.name" class="mt-2">
                <h3 class="font-heading pb-2.5 font-extrabold">{{ t.name }}</h3>
                <ul><li v-for="p in t.places" :key="p.slug"><GuideRow :place="p" /></li></ul>
              </section>
            </template>
            <ul v-if="mapState !== 'failed'" class="grid gap-3 sm:grid-cols-2">
              <li v-for="p in found.places" :key="p.slug" class="flex flex-col gap-2 rounded-ds-l border border-ds-line p-4" :data-place="p.slug">
                <GuideStatus :bookable="p.bookable" />
                <h3 class="font-heading text-xl font-bold leading-snug tracking-[-0.3px]"><NuxtLink :to="guidePath(p.slug)" class="title">{{ p.title }}</NuxtLink></h3>
                <p class="text-ds-ink-muted">{{ p.town ? `Near ${p.town}` : p.kindName }}{{ p.bookable ? p.howLong ? `, ${p.howLong[0]!.toLowerCase()}${p.howLong.slice(1)}` : '' : `. ${guideStepLine(p.steps)}` }}</p>
                <template v-if="p.bookable">
                  <p v-if="offline" class="mt-1 font-semibold">I need a signal to check {{ on ? dayWords({ weekday: 'long' }) : 'a day' }} and book it.</p>
                  <NuxtLink v-else-if="area.plan" :to="joinLink(p)" class="go mt-auto">{{ on ? `Add it to ${dayWords({ weekday: 'long' })}` : 'Add it to a plan' }}</NuxtLink>
                  <NuxtLink v-else :to="`/experiences/${p.book}`" class="go mt-auto">See days and book</NuxtLink>
                </template>
                <template v-else>
                  <button type="button" class="quiet mt-auto" aria-haspopup="dialog" @click="tell(p)">Tell me when<span class="sr-only"> I can book {{ p.title }}</span></button>
                  <p v-if="offline" class="text-ds-ink-muted">I keep your number on this phone and send it later.</p>
                </template>
              </li>
            </ul>
          </template>
        </section>

        <button type="button" class="say" aria-haspopup="dialog" @click="talking = true">
          <span class="orb" aria-hidden="true" />Or just tell me what you're after
        </button>
      </template>

      <template v-else>
        <h1 class="font-heading way-h">I've only just started around {{ area.near }}</h1>
        <div class="aspect-[390/220] max-h-72 w-full overflow-hidden rounded-ds-xl"><LazyGuideDrawing hydrate-never kind="" /></div>
        <p>I have no places to show you here yet. I find each one and try it before I sell it, so it takes a while.</p>
      </template>

      <section v-if="area.others.length" aria-labelledby="others-h">
        <h2 id="others-h" class="font-heading mb-3 text-xl font-bold tracking-[-0.3px]">{{ area.places.length ? 'Somewhere else' : 'Where I\'ve got further' }}</h2>
        <ul class="border-b border-ds-line">
          <li v-for="a in area.others" :key="a.slug">
            <NuxtLink :to="guideAreaPath(a.slug)" class="other">
              <span><span class="block font-bold leading-snug">{{ a.name }}</span><span class="text-sm text-ds-ink-muted">{{ placesWords(a.places)[0]!.toUpperCase() }}{{ placesWords(a.places).slice(1) }}{{ a.bookable ? `, ${a.bookable} you can book today` : '' }}</span></span>
              <svg width="18" height="18" viewBox="0 0 24 24" class="flex-none" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
            </NuxtLink>
          </li>
        </ul>
      </section>

      <GuideTip :title="area.places.length ? found.none ? 'Know one?' : 'Know a place I don\'t?' : `Know a place around ${area.near}?`" text="Tell me on WhatsApp. If I take it, your name can go on its page." />
    </div>

    <component :is="tellSheet" v-if="telling && tellSheet" :place="telling" :ready="ready(telling)" @close="telling = null" />
    <LazyGuideTalkSheet v-if="talking" :words="said" :near="area.near" @close="talking = false" @words="said = $event" @heard="go" />
  </div>
</template>

<style scoped>
.way-h { font-size: 2.25rem; font-weight: 800; line-height: 1.08; letter-spacing: -0.02em; text-wrap: balance; }
.way-h2 { font-size: 1.5rem; font-weight: 800; line-height: 1.2; letter-spacing: -0.5px; }
.tile { display: flex; flex-direction: column; justify-content: space-between; gap: 0.5rem; min-height: 112px; padding: 0.875rem; border: 1px solid var(--ds-line); border-radius: var(--ds-radius-l); }
.tile.is-on { padding: calc(0.875rem - 1px); border: 2px solid var(--ds-ink); }
.chip { min-height: 48px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: var(--ds-surface); font-size: 0.875rem; font-weight: 600; }
.go, .quiet { display: flex; align-items: center; justify-content: center; min-height: 48px; border-radius: var(--ds-radius-m); font-weight: 700; }
.go { background: var(--ds-primary); color: var(--ds-on-primary); }
.go:hover { background: var(--ds-primary-hover); }
.quiet { border: 1px solid var(--ds-line-strong); background: var(--ds-surface-raised); }
.quiet:hover, .chip:hover, .say:hover, .tile:hover { border-color: var(--ds-ink); }
.title:hover { text-decoration: underline; text-underline-offset: 3px; }
.map-open { align-self: flex-start; min-height: 48px; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }
.say { display: flex; align-items: center; gap: 0.875rem; min-height: 64px; padding: 0 1.25rem 0 0.5rem; border: 1px solid var(--ds-line); border-radius: 999px; background: var(--ds-surface-raised); box-shadow: var(--ds-shadow-float); font-weight: 700; text-align: left; }
.orb { flex: none; width: 48px; height: 48px; border-radius: 50%; background: radial-gradient(circle at 35% 30%, #fbe3b0 0%, var(--ds-sun) 42%, var(--ds-mango) 100%); }
.other { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; min-height: 4.5rem; border-top: 1px solid var(--ds-line); }
.tile:focus-visible, .chip:focus-visible, .go:focus-visible, .quiet:focus-visible, .title:focus-visible, .map-open:focus-visible, .say:focus-visible, .other:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
