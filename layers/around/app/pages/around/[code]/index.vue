<script setup lang="ts">
/**
 * People around for one trip, /around/<booking code>?token=… (#935, D384,
 * D387): off, what it would show and the way to turn it on; on, what others
 * are up for and the open tables. There is never a list of people. The link
 * is the booking's own, so nothing of it is indexed or passed on.
 * docs/code/68-people-around.md
 */
definePageMeta({ layout: 'guest', auth: false })
const route = useRoute()
const code = String(route.params.code ?? '').toUpperCase()
const token = typeof route.query.token === 'string' ? route.query.token : ''
useThemeSkin(null)
const appName = useSiteBrand().name
useSeoMeta({ title: `People around · ${appName}`, robots: 'noindex, nofollow' })
useHead({ titleTemplate: null, meta: [{ name: 'referrer', content: 'no-referrer' }] })

const { view, error, busy, act } = await useAround(code, token)
if (error.value || !view.value) throw createError({ statusCode: 404, statusMessage: 'Booking not found', fatal: true })
const v = computed(() => view.value!)
// Not offered on this trip: it may be a funeral's (D420)
useNoLine(() => !!v.value.why)

const NOT_HERE: Record<string, string> = {
  off: 'People around is off for now. Your trip and your plans are just as they were. Nobody can see you.',
  over: 'This trip is over, so nobody can see you any more.',
  // Never that somebody reported them: with one chat, that would say who
  hidden: 'People around is paused for you, and nobody can see you, while a person here looks at something. Your trip and your plans are just as they were.',
  kept_off: 'A person here has taken you off People around, and nobody can see you. Your trip and your plans are just as they were. If you think that\'s wrong, Ask a person at the top of this page.'
}
const picked = ref<string>(v.value.me.ups[0] ?? v.value.ups[0]!.key)
/* Turned on just now: open on the first thing they picked */
watch(() => v.value.on, (on) => { if (on) picked.value = v.value.ups.find(u => u.tables.length)?.key ?? v.value.me.ups[0] ?? picked.value })
const now = computed(() => v.value.ups.find(u => u.key === picked.value)!)
const opening = ref(false)
async function open(a: Parameters<typeof act>[0]) {
  if (await act(a)) opening.value = false
}
const mapLink = (m: { lat: number | null, lng: number | null }) => m.lat != null && m.lng != null ? `https://www.google.com/maps/search/?api=1&query=${m.lat},${m.lng}` : null
/* The button tapped is often gone once it worked: focus goes to the part of the page that changed, which a screen reader then says */
async function go(a: Parameters<typeof act>[0], to = 'ar-top') {
  if (!await act(a)) return
  await nextTick()
  ;(document.getElementById(to) ?? document.getElementById('ar-top'))?.focus()
}
const changing = ref(false)
const ups = ref<string[]>([])
function change() {
  ups.value = [...v.value.me.ups]
  changing.value = true
}
async function saveUps() {
  if (!await act({ do: 'ups', ups: ups.value })) return
  changing.value = false
  picked.value = v.value.me.ups[0] ?? picked.value
}
const upFor = computed(() => v.value.ups.filter(u => v.value.me.ups.includes(u.key)).map(u => u.label).join(', '))
</script>

<template>
  <article class="mx-auto max-w-xl px-4 pb-16 pt-5">
    <p class="text-sm"><NuxtLink :to="{ path: `/booking/${code}`, query: { token } }" class="underline">Back to your trip</NuxtLink></p>

    <template v-if="v.why">
      <h1 id="ar-top" tabindex="-1" class="mt-1 font-heading text-3xl leading-tight outline-none">People around</h1>
      <p class="note mt-4" role="status">{{ NOT_HERE[v.why] ?? 'People around isn\'t on this trip. Nobody can see you.' }}</p>
      <button v-if="v.mine && v.why !== 'over'" type="button" class="quiet mt-2" :disabled="busy" @click="go({ do: 'off' })">Turn it off for this trip, whatever changes</button>
      <AroundChats :chats="v.chats" :code="code" :token="token" />
    </template>

    <template v-else-if="!v.on">
      <h1 id="ar-top" tabindex="-1" class="mt-1 font-heading text-3xl leading-tight outline-none">Meet people on your trip</h1>
      <AroundOff :view="v" :busy="busy" @act="go" />
      <AroundChats :chats="v.chats" :code="code" :token="token" />
    </template>

    <template v-else>
      <h1 id="ar-top" tabindex="-1" class="mt-1 font-heading text-3xl leading-tight outline-none">What are you up for?</h1>
      <div class="note mt-3 flex items-center justify-between gap-3">
        <p><b>{{ v.me.open ? 'You can be seen' : 'You can be seen from' }}</b> {{ v.me.open ? `until ${aroundDay(v.me.until)}` : aroundDay(v.me.from) }}</p>
        <button type="button" class="quiet flex-none" :disabled="busy" @click="go({ do: 'off' })">Turn off</button>
      </div>
      <p class="mt-2 flex flex-wrap items-center gap-x-2">You're up for: {{ upFor }}. <button type="button" class="quiet" @click="change">Change<span class="sr-only"> what you're up for</span></button></p>

      <section v-if="v.myTables.some(t => t.asks.some(a => !a.answer))" class="mt-6" aria-labelledby="ar-want">
        <h2 id="ar-want" tabindex="-1" class="outline-none text-xl font-extrabold">Someone would like a seat</h2>
        <ul class="mt-2 grid gap-3">
          <template v-for="t in v.myTables" :key="t.id">
            <li v-for="a in t.asks.filter(x => !x.answer)" :key="a.id" class="want">
              <p><b>{{ a.who.firstName }}</b>, here for: {{ a.who.occasion.toLowerCase() }}, {{ aroundDays(a.who.first, a.who.until) }}</p>
              <p class="text-sm">{{ t.told?.what }}, {{ aroundDay(t.date) }}, {{ t.told?.time }}</p>
              <p class="mt-1 text-sm">If you say yes, they see what it is, when, with whom and where to meet.</p>
              <div class="mt-3 grid grid-cols-2 gap-2">
                <button type="button" class="main" :disabled="busy || !t.left" :aria-label="t.left ? `Yes to ${a.who.firstName}` : `Full: no seat for ${a.who.firstName}`" @click="go({ do: 'answer', ask: a.id, yes: true }, 'ar-mine')">{{ t.left ? 'Yes' : 'Full' }}</button>
                <button type="button" class="second" :disabled="busy" :aria-label="`Not this time, ${a.who.firstName}`" @click="go({ do: 'answer', ask: a.id, yes: false }, 'ar-want')">Not this time</button>
              </div>
            </li>
          </template>
        </ul>
      </section>

      <AroundChats :chats="v.chats" :code="code" :token="token" />

      <section v-if="v.myAsks.length" class="mt-6" aria-labelledby="ar-asked">
        <h2 id="ar-asked" tabindex="-1" class="outline-none text-xl font-extrabold">Where you asked</h2>
        <ul class="mt-2 grid gap-3">
          <template v-for="a in v.myAsks" :key="a.id">
            <AroundTable v-if="a.table && a.answer !== 'no'" :table="a.table" asked>
              <p v-if="a.moved" class="mt-2 font-bold">The day has changed since you asked.</p>
              <template v-if="a.meet && a.table.told">
                <p class="said mt-3" role="status"><b>{{ a.table.startedBy }} said yes.</b> {{ a.meet.point ? `Meet at ${a.meet.point}.` : `Ask ${a.table.told.partner} where to meet.` }} <a v-if="mapLink(a.meet)" :href="mapLink(a.meet)!" target="_blank" rel="noopener" class="font-bold underline">See the map<span class="sr-only"> (opens Google Maps)</span></a></p>
                <NuxtLink :to="a.meet.book" class="main mt-3">Book your place for {{ a.table.told.time }}</NuxtLink>
              </template>
              <p v-else class="said mt-3">{{ a.table.startedBy }} hasn't answered yet. If they say yes, you'll see exactly what it is, when and where to meet.</p>
              <button type="button" class="quiet mt-1" :disabled="busy" @click="go({ do: 'withdraw', ask: a.id }, 'ar-asked')">{{ a.answer ? 'I can\'t make it' : 'Take it back' }}</button>
            </AroundTable>
            <li v-else class="want">
              <p>{{ a.answer === 'no' ? `${a.what}: not this time. There may be other tables.` : a.answer ? `${a.what}: the table you were joining has closed. If you booked your own place, it still stands.` : `${a.what}: the table has closed.` }}</p>
              <button type="button" class="quiet" :disabled="busy" @click="go({ do: 'withdraw', ask: a.id }, 'ar-asked')">Clear this</button>
            </li>
          </template>
        </ul>
      </section>

      <p v-if="!v.me.open" class="note mt-5">You'll see what others are up for once they can see you, from {{ aroundDay(v.me.from) }}.</p>
      <template v-else>
        <p class="mt-5">Tap one to see the tables with seats.</p>
        <AroundBubbles v-model="picked" :ups="v.ups" class="mt-2" />
        <section class="mt-4" aria-labelledby="ar-tables">
          <h2 id="ar-tables" tabindex="-1" class="outline-none text-xl font-extrabold">{{ now.label }}, while you're here</h2>
          <p v-if="now.tables.length" class="mt-1">Asking commits you to nothing. What it is exactly, when and with whom shows once they say yes.</p>
          <ul v-if="now.tables.length" class="mt-3 grid gap-3">
            <AroundTable v-for="t in now.tables" :key="t.id" :table="t">
              <button type="button" class="second mt-3 w-full" :disabled="busy" :aria-label="`Ask to join ${t.startedBy}: ${t.kind}, ${aroundDay(t.date)}, in the ${t.part}`" @click="go({ do: 'ask', table: t.id }, 'ar-asked')">Ask to join</button>
            </AroundTable>
          </ul>
          <p v-else class="mt-2">Nobody has opened one with seats yet.{{ v.mayOpen ? ' You could be the first.' : '' }}</p>
        </section>
      </template>

      <section v-if="v.myTables.length" class="mt-7" aria-labelledby="ar-mine">
        <h2 id="ar-mine" tabindex="-1" class="outline-none text-xl font-extrabold">{{ v.myTables.length === 1 ? 'Your table' : 'Your tables' }}</h2>
        <ul class="mt-2 grid gap-3">
          <AroundTable v-for="t in v.myTables" :key="t.id" :table="t" mine>
            <p v-if="t.asks.some(a => a.answer)" class="mt-2">{{ t.asks.filter(a => a.answer).map(a => a.who.firstName).join(', ') }} {{ t.asks.filter(a => a.answer).length === 1 ? 'is' : 'are' }} joining you.</p>
            <button type="button" class="quiet mt-1" :disabled="busy" :aria-label="`Close this table: ${t.told?.what}`" @click="go({ do: 'close', table: t.id }, 'ar-mine')">Close this table</button>
          </AroundTable>
        </ul>
      </section>
      <button v-if="v.mayOpen" type="button" class="second mt-4 w-full" @click="opening = true">Open a table</button>

      <p class="mt-7 font-bold">Meet in a public place the first time, and tell someone where you are going.</p>
      <details class="safe mt-3">
        <summary>How I keep this safe</summary>
        <ul class="list-disc space-y-1.5 pb-3 pl-5">
          <li>There is no list of people to look through. Others see a first name, what the trip is for, its days and the region.</li>
          <li>You book and pay for your own place. Never send anyone money.</li>
          <li>After a yes you can write to each other here. Numbers, emails and links are taken out.</li>
          <li>Block or report from any message. They're hidden from everyone until a person here has read the chat, and aren't told who said so.</li>
          <li>In danger now? Call <a href="tel:112" class="font-bold underline">112</a>, Ghana's emergency number.</li>
        </ul>
      </details>
      <LazySlideSheet v-if="changing" labelledby="ar-change" @close="changing = false">
        <template #top><h2 id="ar-change" class="font-heading text-xl font-extrabold">Change it</h2></template>
        <form class="px-5 pb-6 pt-1" @submit.prevent="saveUps">
          <AroundPicks v-model="ups" :most="v.rules.picks" />
          <button type="submit" class="main mt-5" :disabled="busy || !ups.length">Save</button>
        </form>
      </LazySlideSheet>
      <LazyAroundOpenSheet v-if="opening" :view="v" :busy="busy" @act="open" @close="opening = false" />
    </template>
  </article>
</template>

<style scoped>
.note { padding: 0.875rem 1.125rem; border-radius: var(--ds-radius-l); background: var(--ds-surface-tint); color: var(--ds-ink); }
.want { padding: 1rem; border-radius: var(--ds-radius-l); background: var(--ds-calm); color: var(--ds-ink); }
.said { padding: 0.75rem 1rem; border-radius: var(--ds-radius-l); background: var(--ds-calm); color: var(--ds-ink); }
.main { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 48px; padding: 0 1rem; border-radius: 999px; background: var(--ds-primary); color: var(--ds-on-primary); font-weight: 800; text-align: center; }
.main:disabled { background: var(--ds-surface-muted); color: var(--ds-ink-muted); }
.second { min-height: 48px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; color: var(--ds-ink); font-weight: 800; }
.second:disabled { border-color: var(--ds-line); color: var(--ds-ink-muted); }
.quiet { min-height: 48px; font-weight: 700; text-decoration: underline; }
.safe { border-block: 1px solid var(--ds-line); }
.safe summary { display: flex; align-items: center; min-height: 52px; font-weight: 700; cursor: pointer; }
button:focus-visible, a:focus-visible, summary:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
