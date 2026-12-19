<script setup lang="ts">
/**
 * Where are you starting from? (#131, D182; canvas "Near you · A", the mix
 * chosen 16 Dec). Near me asks the phone for its place only when tapped and
 * keeps it to about a kilometre, on this phone only; or a named place; or
 * "I'm abroad", which shows prices in pounds, dollars or euros beside the
 * cedis. The places are listed under their regions, with Homecoming's
 * "start at Kotoka" at the top (#540, D262). Loaded only when opened.
 * Guest page: no Nuxt UI.
 */
import type { Foreign } from '../../shared/utils/fx'
import type { NearFrom } from '../../shared/utils/nearYou'

const emit = defineEmits<{ chose: [NearFrom | null], close: [] }>()
const dlg = ref<HTMLDialogElement | null>(null)
onMounted(() => dlg.value?.showModal())
const problem = ref<string | null>(null)
const finding = ref(false)
const currency = useState<Foreign | null>('fx-currency', () => null)

function choose(f: NearFrom | null) {
  emit('chose', f)
  dlg.value?.close()
}
function nearMe() {
  problem.value = null
  if (!('geolocation' in navigator)) {
    problem.value = 'This browser can\'t say where you are. Pick a place instead.'
    return
  }
  finding.value = true
  navigator.geolocation.getCurrentPosition((pos) => {
    finding.value = false
    const spot = roundSpot(pos.coords.latitude, pos.coords.longitude)
    if (spot) choose({ slug: null, name: 'where you are', ...spot })
    else problem.value = 'No place came back (perhaps it was turned off). Pick a place instead.'
  }, () => {
    finding.value = false
    problem.value = 'No place came back (perhaps it was turned off). Pick a place instead.'
  }, { enableHighAccuracy: false, timeout: 10_000, maximumAge: 600_000 })
}
function abroad(c: Foreign) {
  currency.value = c
  try {
    localStorage.setItem(FX_CHOICE_KEY, c)
  }
  catch { /* storage off: for this visit only */ }
  choose(startPlace('kotoka-airport') as NearFrom)
}
/** Back to cedis alone, whatever the browser's region says; the starting place stays */
function cedisOnly() {
  currency.value = null
  try {
    localStorage.setItem(FX_CHOICE_KEY, FX_CEDIS_ONLY)
  }
  catch { /* storage off: for this visit only */ }
  dlg.value?.close()
}
</script>

<template>
  <dialog ref="dlg" class="n-sheet" aria-labelledby="n-h" @close="emit('close')" @click.self="dlg?.close()">
    <div class="p-5">
      <div class="flex items-start justify-between gap-2">
        <h2 id="n-h" class="font-heading text-xl font-extrabold">Where are you starting from?</h2>
        <button type="button" class="n-x" aria-label="Close" @click="dlg?.close()">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      <p class="mt-1 text-sm text-ds-ink-muted">I sort things by how long they take to get to by road.</p>
      <div class="n-home mt-4">
        <p class="text-sm font-bold">Coming home for Homecoming? I'll start you at Kotoka</p>
        <p class="text-[0.8125rem] text-ds-ink-muted">and plan from the moment you land.</p>
        <button type="button" class="n-chip mt-2" @click="choose(startPlace(AIRPORT_SLUG) as NearFrom)">Start at Kotoka airport</button>
      </div>
      <button type="button" class="n-wide mt-4" :disabled="finding" @click="nearMe">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l18-8-8 18-2-8z" /></svg>
        {{ finding ? 'Asking your phone…' : 'Near me' }}
      </button>
      <p class="mt-1 text-center text-[0.8125rem] text-ds-ink-muted">Your phone asks first. I keep only the area, on this phone.</p>
      <p v-if="problem" class="mt-2 text-sm font-semibold text-ds-danger" role="alert">{{ problem }}</p>
      <p class="mt-4 text-sm font-bold">Or a place</p>
      <div v-for="g in placesByRegion()" :key="g.region" class="mt-2" role="group" :aria-labelledby="`n-r-${g.region.replace(/\s/g, '')}`">
        <p :id="`n-r-${g.region.replace(/\s/g, '')}`" class="n-region">{{ g.region }}</p>
        <div class="mt-1 flex flex-wrap gap-2">
          <button v-for="p in g.places" :key="p.slug" type="button" class="n-chip" @click="choose(p)">{{ p.name }}</button>
        </div>
      </div>
      <p class="mt-4 text-sm font-bold">Planning from abroad?</p>
      <p class="text-[0.8125rem] text-ds-ink-muted">I'll show prices in your money beside the cedis, and times from the airport. You pay in cedis.</p>
      <div class="mt-2 flex flex-wrap gap-2">
        <button type="button" class="n-chip" :aria-pressed="currency === 'GBP'" @click="abroad('GBP')">Pounds (£)</button>
        <button type="button" class="n-chip" :aria-pressed="currency === 'USD'" @click="abroad('USD')">Dollars ($)</button>
        <button type="button" class="n-chip" :aria-pressed="currency === 'EUR'" @click="abroad('EUR')">Euros (€)</button>
        <button type="button" class="n-chip" :aria-pressed="currency === null" @click="cedisOnly">Cedis only</button>
      </div>
      <button type="button" class="mt-5 w-full text-sm font-semibold text-ds-ink-muted underline" @click="choose(null)">Don't sort by place</button>
    </div>
  </dialog>
</template>

<style scoped>
.n-x { display: grid; place-items: center; flex: none; width: 44px; height: 44px; margin: -10px -10px 0 0; border-radius: 999px; color: var(--ds-ink); }
.n-x:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
.n-sheet { width: 100%; max-width: 28rem; max-height: 92vh; margin: auto auto 0; padding: 0; border: 0; border-radius: 24px 24px 0 0; background: #fff; color: var(--ds-ink); overflow-y: auto; }
@media (min-width: 640px) { .n-sheet { margin: auto; border-radius: 24px; } }
.n-sheet::backdrop { background: rgb(34 34 34 / 0.4); }
.n-wide { display: flex; width: 100%; align-items: center; justify-content: center; gap: 0.5rem; min-height: 48px; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-weight: 800; }
.n-chip { min-height: 44px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-size: 0.875rem; font-weight: 700; color: var(--ds-ink); }
.n-home { padding: 0.75rem 1rem; border-radius: 16px; background: var(--ds-surface-tint); }
.n-region { font-size: 0.75rem; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; color: var(--ds-ink-muted); }
.n-chip[aria-pressed='true'] { border-color: var(--ds-ink); background: var(--ds-surface-tint); }
button:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
