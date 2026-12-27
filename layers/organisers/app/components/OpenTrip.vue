<script setup lang="ts">
/**
 * A trip open to join, for someone who hasn't joined (#892, D416, canvas
 * "Organisers", chosen row): the postcard over the day hour by hour, then
 * taking a place. The server gave it nothing about anyone going. Once they
 * are in, the shared plan's own page takes over.
 */
import type { GroupView } from '../../../groups/app/composables/useGroup'

const props = defineProps<{ view: GroupView, code: string, ready: boolean }>()
const emit = defineEmits<{ joined: [], changed: [] }>()

const o = computed(() => props.view.open!)
const who = computed(() => o.value.organiser?.name ?? 'The organiser')
const title = computed(() => props.view.name || props.view.occasion)
const days = computed(() => [...new Set(props.view.stops.map(s => s.date))])
const quiet = computed(() => isQuiet(props.view.theme))
const onWater = computed(() => props.view.stops.some(s => /cruise|boat|kayak|canoe|ferry/i.test(s.label)))
const price = computed(() => o.value.price.perPersonPesewas == null ? 'To confirm' : formatCedis(o.value.price.perPersonPesewas))
/** Where to meet is the one thing the day leaves out: said once, at the bus or the first stop */
const firstPlace = computed(() => Math.max(0, props.view.stops.findIndex(s => s.transfer)))
/** The figure is for every place taken: a shared boat or bus costs each more with fewer on it */
const priceNote = computed(() => `It's worked out with ${o.value.price.people === 1 ? '1 person' : `all ${o.value.price.people} people`} coming, so it can be more with fewer.${o.value.price.hostPrices ? ' The host confirms the price for a group this size.' : ''} You'll see the final price before anyone pays.`)
const joining = ref(false)
const back = ref(false)
const shareUrl = () => `${location.origin}/g/${props.code}?utm_source=whatsapp&utm_campaign=open-trip`

const dock = ref<HTMLElement | null>(null)
useDockSpace(dock, { guess: '7rem' })
</script>

<template>
  <LazyOpenTripJoin v-if="joining" :view="view" :code="code" @back="joining = false" @joined="emit('joined')" @changed="emit('changed')" />
  <div v-else class="pb-6 font-sans">
    <div class="mx-auto max-w-xl px-4">
      <div class="flex min-h-[56px] items-center justify-between gap-3">
        <NuxtLink v-if="o.organiser?.slug" :to="`/o/${o.organiser.slug}`" class="flex min-h-[44px] min-w-0 items-center gap-2 text-sm font-bold underline">
          <img v-if="o.organiser.photo" :src="o.organiser.photo" alt="" width="32" height="32" class="size-8 flex-none rounded-full object-cover">
          <span class="truncate">{{ who }}'s trips</span>
        </NuxtLink>
        <span v-else />
        <ShareButton v-if="o.state !== 'paused'" :title="`${title}, ${tripDayShort(view.date)}`" :text="`${title}, ${tripDayLong(view.date)}. See the day and take a place.`" :url="shareUrl" />
      </div>

      <article class="card" :aria-labelledby="'ot-h'">
        <svg v-if="!quiet" viewBox="0 0 358 150" class="scene" aria-hidden="true" preserveAspectRatio="xMidYMax slice">
          <rect width="358" height="150" fill="#bfe0f2" />
          <circle cx="276" cy="50" r="24" fill="var(--ds-sun)" />
          <path d="M0 92C40 58 78 60 118 86C156 46 206 48 246 84C284 62 322 66 358 88V150H0Z" fill="#5d9c8c" />
          <template v-if="onWater">
            <path d="M0 104H358V150H0Z" fill="#0e6ba8" />
            <path d="M112 108H232L216 128H130Z" fill="#fff" />
            <path d="M134 92H206V108H134ZM150 78H190V92H150Z" fill="#fcefe2" />
            <path d="M142 97H198" stroke="#0e6ba8" stroke-width="5" stroke-dasharray="8 6" />
            <path d="M20 126C34 120 48 132 62 126M262 134C276 128 290 140 304 134" fill="none" stroke="#bfe0f2" stroke-width="3" stroke-linecap="round" />
          </template>
          <template v-else>
            <path d="M0 112C90 96 250 126 358 106V150H0Z" fill="#3f7c6c" />
            <path d="M150 150C160 128 196 124 186 106" fill="none" stroke="#fcefe2" stroke-width="9" stroke-linecap="round" />
          </template>
        </svg>
        <div class="p-[1.125rem]">
          <p class="text-sm font-bold">{{ tripDayLong(view.date) }}{{ view.nights ? `, ${view.nights} ${view.nights === 1 ? 'night' : 'nights'}` : '' }} · {{ who }} organises</p>
          <h1 id="ot-h" class="mt-1 font-heading text-[2rem] font-extrabold leading-[1.1] tracking-[-0.02em]">{{ title }}</h1>
          <dl class="facts">
            <div><dt>{{ o.price.perPersonPesewas == null ? 'A person' : o.price.toConfirm.length ? 'A person, so far' : o.price.hostPrices ? 'A person, about' : 'A person' }}</dt><dd>{{ price }}</dd></div>
            <div><dt>Places</dt><dd>{{ o.left }} of {{ o.places }} left</dd></div>
            <div><dt>Join by</dt><dd>{{ tripDayStub(o.until) }}</dd></div>
          </dl>
        </div>
      </article>

      <p v-if="o.price.perPersonPesewas != null" class="mt-4 text-base">
        <template v-if="o.price.toConfirm.length"><b>That's what is priced so far.</b> Still to come: {{ o.price.toConfirm.join(', ').toLowerCase() }}.</template>
        <template v-else><b>That's the whole {{ days.length > 1 ? 'trip' : 'day' }}.</b></template>
        {{ priceNote }}
      </p>

      <p v-else class="mt-4 text-base">The price is still being worked out. You'll see all of it before anyone pays.</p>

      <section class="mt-6" aria-labelledby="ot-day">
        <h2 id="ot-day" class="font-heading text-[1.375rem] font-extrabold">{{ days.length > 1 ? 'The days' : 'The day' }}</h2>
        <template v-for="d in days" :key="d">
          <h3 v-if="days.length > 1" class="mt-4 text-sm font-extrabold">{{ tripDayLong(d) }}</h3>
          <ol class="sky mt-3">
            <li v-for="(s, i) in view.stops" v-show="s.date === d" :key="`${s.product}-${s.day}-${i}`" class="flex items-start gap-3">
              <span class="hour">{{ s.time }}</span>
              <span class="stop"><b class="block">{{ s.label }}</b><span v-if="i === firstPlace" class="block text-sm text-ds-ink-muted">Where to meet shows once you join</span></span>
            </li>
          </ol>
        </template>
      </section>

      <OrganiserHow :name="who" class="mt-8" />
      <button v-if="o.state === 'open'" type="button" class="mt-4 min-h-[44px] text-sm font-bold underline" :disabled="!ready" @click="back = true">Already in? Open your plan here</button>
    </div>

    <div ref="dock" class="dock">
      <div v-if="o.state === 'open'" class="mx-auto flex max-w-xl items-center justify-between gap-3 px-4">
        <div>
          <p class="text-sm text-ds-ink-muted">Nothing to pay today</p>
          <p class="text-lg font-extrabold">{{ placesLeftWords(o.left) }}</p>
        </div>
        <button type="button" class="o-btn px-9" :disabled="!ready" @click="joining = true">Join</button>
      </div>
      <div v-else class="mx-auto max-w-xl px-4" role="status">
        <p class="text-lg font-extrabold">{{ o.state === 'full' ? `All ${o.places} places are taken` : o.state === 'booked' ? 'The trip is booked, so the group is set' : o.state === 'paused' ? 'Nobody new can join just now' : `Joining closed${view.date && o.until < view.date ? ` on ${tripDayShort(o.until)}` : ''}` }}</p>
        <p class="mt-0.5 text-sm">{{ o.state === 'full' ? `If someone drops out before ${tripDayShort(o.until)}, their place opens here again.` : 'Already in? Your plan is safe. Open it on the phone you joined with, or here.' }}</p>
        <div class="mt-2 flex flex-wrap gap-2">
          <button type="button" class="o-chip" :disabled="!ready" @click="back = true">I'm already in</button>
          <NuxtLink v-if="o.organiser?.slug" :to="`/o/${o.organiser.slug}`" class="o-chip">See {{ who }}'s other trips</NuxtLink>
        </div>
      </div>
    </div>
    <LazyGroupJoinSheet v-if="back" mode="back" :code="code" :trip-name="title" @done="emit('joined')" @close="back = false" />
  </div>
</template>

<style scoped>
.card { overflow: hidden; border-radius: 24px; background: var(--theme-accent); color: var(--theme-accent-ink); }
.scene { display: block; width: 100%; height: 9.5rem; }
.facts { display: grid; grid-template-columns: repeat(3, auto); justify-content: space-between; gap: 0.75rem; margin-top: 1rem; padding-top: 0.875rem; border-top: 2px dashed color-mix(in srgb, currentColor 45%, transparent); }
.facts dt { font-size: 0.8125rem; font-weight: 600; }
.facts dd { font-size: 1.0625rem; font-weight: 800; }
.sky { position: relative; display: flex; flex-direction: column; gap: 0.625rem; }
.sky::before { content: ''; position: absolute; top: 0; bottom: 0; left: 3.5rem; width: 0.625rem; border-radius: 0.5rem; background: linear-gradient(180deg, #fde2c4 0%, #cfe9f7 34%, #9fd3ee 58%, #fbd59a 84%, #f0a37a 100%); }
.hour { width: 2.75rem; flex: none; padding-top: 0.75rem; text-align: right; font-size: 0.8125rem; font-weight: 700; font-variant-numeric: tabular-nums; color: var(--ds-ink-muted); }
.stop { flex: 1; min-width: 0; margin-left: 1.25rem; padding: 0.6875rem 0.875rem; border: 1px solid var(--ds-line); border-radius: 16px; background: #fff; color: var(--ds-ink); }
.dock { position: fixed; right: 0; bottom: 0; left: 0; z-index: 20; padding: 0.875rem 0 max(1.125rem, env(safe-area-inset-bottom)); border-radius: 24px 24px 0 0; background: #fff; color: var(--ds-ink); box-shadow: 0 -4px 16px rgb(34 34 34 / 0.1); }
.o-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 52px; border-radius: 999px; background: var(--theme-accent); color: var(--theme-accent-ink); font-size: 1rem; font-weight: 800; }
.o-chip { display: inline-flex; align-items: center; min-height: 2.75rem; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-size: 0.875rem; font-weight: 700; }
.o-btn:disabled, .o-chip:disabled { opacity: 0.6; }
a:focus-visible, button:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
