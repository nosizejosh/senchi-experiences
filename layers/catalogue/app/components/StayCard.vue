<script setup lang="ts">
/**
 * A stay on the Stays door (#226): photos you can swipe (arrows on hover
 * with a mouse, dots for where you are), the price for the nights as a pill
 * on the photo, the name, who runs it and anything to know. The name links
 * to the listing (#227); so does every photo, out of the tab order so the
 * card is one stop for keyboards and screen readers. A stay that needs more
 * nights offers to make it so.
 */
type Photo = { src: string, alt: string, credit?: string }
export interface StayCardData {
  slug: string
  name: string
  partnerName: string
  photo: Photo | null
  photos?: Photo[]
  amountPesewas: number | null
  note: string | null
  availability: 'open' | 'closed' | 'full' | 'on_request' | 'too_short'
  minNights?: number | null
  bestFor?: number | null
  tooSmall?: boolean
  sleepsUpTo?: number | null
  /** From guests who went, once enough have (#774, D464) */
  rating?: { average: number, count: number } | null
}
const props = defineProps<{ stay: StayCardData, to: string | Record<string, unknown>, nights: number, guests: number, firstDay: string, /** Its one line of travel: "in Akosombo", "Senchi, about 1 h 50 from Accra" (#1270, D470) */ where?: string | null }>()
const emit = defineEmits<{ nights: [n: number] }>()

const photos = computed(() => props.stay.photos?.length ? props.stay.photos.slice(0, 6) : props.stay.photo ? [props.stay.photo] : [])
// Only the cover renders at first; the rest of the strip appears when the
// guest reaches for it (hover, touch, focus) or the page goes idle (#239):
// nine cards × five photos was most of the Stays door's start-up work
const primed = ref(false)
const prime = () => { primed.value = true }
const shown = computed(() => primed.value ? photos.value : photos.value.slice(0, 1))
onMounted(() => {
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback
  if (idle) idle(prime, { timeout: 4000 })
  else setTimeout(prime, 2500)
})
const strip = ref<HTMLDivElement | null>(null)
const at = ref(0)
const onScroll = () => {
  const el = strip.value
  if (el) at.value = Math.round(el.scrollLeft / Math.max(1, el.clientWidth))
}
async function go(step: 1 | -1) {
  if (!primed.value) {
    prime()
    await nextTick()
  }
  const el = strip.value
  if (!el) return
  const next = Math.min(Math.max(at.value + step, 0), photos.value.length - 1)
  el.scrollTo({ left: next * el.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}
const off = computed(() => ['closed', 'full', 'too_short'].includes(props.stay.availability))
const WORDS = ['no one', 'one', 'two', 'three', 'four', 'five', 'six']
const word = (n: number) => WORDS[n] ?? String(n)
const about = useApproxPrice()
const nightsText = computed(() => props.nights === 1 ? '1 night' : `${props.nights} nights`)
</script>

<template>
  <li class="stay-card" :class="{ 'is-off': off }">
    <div class="photo-wrap">
      <div v-if="photos.length" ref="strip" class="strip" @scroll.passive="onScroll" @pointerenter.once="prime" @touchstart.passive.once="prime" @focusin.once="prime">
        <NuxtLink v-for="(p, i) in shown" :key="p.src + i" :to="to" class="slide" tabindex="-1" aria-hidden="true">
          <ProductPhoto :photo="p" sizes="(min-width: 1024px) 16rem, (min-width: 640px) 33vw, 100vw" decorative />
        </NuxtLink>
      </div>
      <NuxtLink v-else :to="to" class="slide is-empty" tabindex="-1" aria-hidden="true">
        <svg class="absolute inset-x-0 bottom-0 w-full" height="50" viewBox="0 0 256 50" preserveAspectRatio="none"><path d="M0 20c32 0 32-10 64-10s32 10 64 10 32-10 64-10 32 10 64 10v30H0z" fill="var(--ds-lagoon-deep)" /></svg>
        <svg class="absolute right-5 top-5" width="34" height="34" viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" fill="var(--ds-sun)" /></svg>
      </NuxtLink>
      <template v-if="photos.length > 1">
        <button v-show="at > 0" type="button" class="nav is-prev" :aria-label="`Previous photo of ${stay.name}`" @click="go(-1)">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
        </button>
        <button v-show="at < photos.length - 1" type="button" class="nav is-next" :aria-label="`Next photo of ${stay.name}`" @click="go(1)">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
        </button>
        <div class="dots" aria-hidden="true"><span v-for="(_, i) in photos" :key="i" :class="{ 'is-on': i === at }" /></div>
      </template>
      <p v-if="!off && stay.amountPesewas != null" class="price-pill" aria-hidden="true">
        {{ formatCedis(stay.amountPesewas) }}<span class="font-semibold opacity-80"> · {{ nightsText }}</span>
      </p>
    </div>
    <div class="mt-2.5">
      <h3 class="font-bold leading-snug">
        <NuxtLink :to="to" class="card-link">{{ stay.name }}</NuxtLink>
      </h3>
      <p class="text-sm text-ds-ink-muted">{{ stay.partnerName }}<RatedMark v-if="stay.rating" :rating="stay.rating" class="ml-2 text-ds-ink" /></p>
      <p v-if="where" class="text-sm font-bold" data-travel>{{ where }}</p>
      <p v-if="off && stay.tooSmall" class="mt-1 text-sm font-semibold text-ds-danger">Sleeps {{ stay.sleepsUpTo === 1 ? 'one' : `up to ${stay.sleepsUpTo}` }}, so it can't take {{ guests }} of you.</p>
      <template v-else-if="stay.availability === 'too_short' && stay.minNights">
        <p class="mt-1 text-sm font-semibold">{{ stay.note }}.</p>
        <button type="button" class="make-nights" @click="emit('nights', stay.minNights!)">Make it {{ stay.minNights }} nights</button>
      </template>
      <p v-else-if="off" class="mt-1 text-sm font-semibold text-ds-danger">{{ stay.availability === 'full' ? 'Full' : 'Not open' }} {{ nights === 1 ? `on ${firstDay}` : 'on one of these nights' }}. Try other dates.</p>
      <template v-else>
        <!-- The price is on the photo; screen readers hear it here, once -->
        <p class="mt-1 text-sm text-ds-ink-muted">
          <span v-if="stay.amountPesewas == null" class="font-bold text-ds-ink">Price to confirm, </span>
          <span v-else class="sr-only">{{ formatCedis(stay.amountPesewas) }} for </span>{{ nightsText }}, {{ guests === 1 ? 'just you' : `${guests} of you` }}
          <span v-if="about(stay.amountPesewas)" class="block text-[0.8125rem] text-ds-ink-muted">{{ about(stay.amountPesewas) }}</span>
        </p>
        <p v-if="stay.bestFor && guests > stay.bestFor" class="text-sm text-ds-ink-muted">Best for {{ word(stay.bestFor) }}, tight for {{ word(guests) }}.</p>
        <p v-if="stay.availability === 'on_request'" class="text-[0.8125rem] font-semibold text-ds-warning">The lodge confirms</p>
      </template>
    </div>
    <!-- The heart sits over the photo but comes after the name for keyboards and screen readers (#229) -->
    <SaveHeart :slug="stay.slug" :name="stay.name" class="card-heart" />
  </li>
</template>

<style scoped>
.stay-card { position: relative; min-width: 0; }
.stay-card.is-off .strip, .stay-card.is-off .is-empty { filter: grayscale(0.6); opacity: 0.75; }
.photo-wrap { position: relative; overflow: hidden; border-radius: var(--ds-radius-xl); aspect-ratio: 1 / 1; background: var(--ds-surface-muted); }
.strip { display: flex; height: 100%; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; }
.strip::-webkit-scrollbar { display: none; }
.slide { position: relative; display: block; flex: 0 0 100%; height: 100%; scroll-snap-align: start; }
.slide.is-empty { background: var(--ds-calm); }
.stay-card { position: relative; }
.card-heart { position: absolute; top: 0.25rem; right: 0.25rem; z-index: 2; }
.card-link { color: inherit; }
.card-link:hover { text-decoration: underline; }
.card-link:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; border-radius: 4px; }
.price-pill { position: absolute; left: 0.625rem; bottom: 0.625rem; padding: 0.3rem 0.7rem; border-radius: 999px; background: var(--ds-surface-raised, #fff); color: var(--ds-ink); font-size: 0.8125rem; font-weight: 800; box-shadow: 0 2px 8px rgb(17 17 17 / 0.18); }
.dots { position: absolute; left: 0; right: 0; top: 0.75rem; display: flex; justify-content: center; gap: 4px; pointer-events: none; }
.dots span { width: 6px; height: 6px; border-radius: 999px; background: rgb(255 255 255 / 0.6); box-shadow: 0 0 2px rgb(0 0 0 / 0.4); }
.dots span.is-on { background: #fff; }
.nav { position: absolute; top: 50%; transform: translateY(-50%); display: none; place-items: center; width: 2rem; height: 2rem; border-radius: 999px; background: rgb(255 255 255 / 0.92); color: var(--ds-ink); box-shadow: 0 2px 6px rgb(17 17 17 / 0.2); }
.nav.is-prev { left: 0.5rem; }
.nav.is-next { right: 0.5rem; }
.nav:focus-visible { outline: 2px solid var(--ds-ink); outline-offset: 2px; }
@media (hover: hover) {
  .photo-wrap:hover .nav, .nav:focus-visible { display: grid; }
}
.make-nights { margin-top: 0.375rem; padding: 0.4rem 0.9rem; border-radius: 999px; background: var(--ds-primary); color: var(--ds-on-primary); font-size: 0.8125rem; font-weight: 700; }
.make-nights:hover { background: var(--ds-primary-hover); }
</style>
