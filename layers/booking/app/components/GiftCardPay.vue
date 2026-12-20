<script setup lang="ts">
/**
 * Pay with a gift card (#62, D170), on the booking page's Pay panel. The
 * card pays what's due now, up to its balance; the server works out the
 * amount and moves the booking on, exactly as a Paystack payment does. A
 * card that covers only part of a deposit leaves the rest to pay by Paystack
 * while the places are held. A guest page: no Nuxt UI, no i18n (D52, D58).
 */
// Money as guest pages write it: GH₵1,500, pesewas only when there are some
const cedis = (p: number | null | undefined) => formatCedis(p) ?? ''
const props = defineProps<{ code: string, token: string, needsTerms: boolean, agreed: boolean, disabled?: boolean }>()
const emit = defineEmits<{ paid: [], wantTerms: [] }>()

const open = ref(false)
const typed = ref('')
const busy = ref(false)
const note = ref<string | null>(null)
const said = ref('')
const input = ref<HTMLInputElement | null>(null)
function show() {
  open.value = true
  nextTick(() => input.value?.focus())
}
// A card typed on the Book sheet (#62, D170) is waiting here, ready to pay with one tap
onMounted(() => {
  try {
    const kept = sessionStorage.getItem('senchi:gift-card')
    if (kept) {
      typed.value = kept
      open.value = true
    }
  }
  catch { /* storage blocked */ }
})
/** The terms' version under System → Bookings (#657) */
const bookingWords = useBookingWords()
async function payWithCard() {
  note.value = null
  said.value = ''
  if (props.needsTerms && !props.agreed) {
    emit('wantTerms')
    return
  }
  if (typed.value.replace(/[\s-]/g, '').length < 12) {
    note.value = 'A gift card code looks like SNX-7K2Q-M4PA-9XRT.'
    return
  }
  busy.value = true
  try {
    const body = { token: props.token, code: typed.value, ...(props.needsTerms ? { acceptTerms: true as const, termsVersion: bookingWords.value.termsVersion } : {}) }
    const r = await $fetch<{ paidPesewas: number, leftOnCardPesewas: number, stillDuePesewas: number }>(`/api/bookings/${props.code}/gift-card`, { method: 'POST', body })
    said.value = `Your gift card paid ${cedis(r.paidPesewas)}.${r.leftOnCardPesewas ? ` ${cedis(r.leftOnCardPesewas)} is left on it for another time.` : ''}${r.stillDuePesewas ? ` ${cedis(r.stillDuePesewas)} is still to pay now.` : ''}`
    typed.value = ''
    open.value = false
    try { sessionStorage.removeItem('senchi:gift-card') }
    catch { /* nothing kept */ }
    emit('paid')
  }
  catch (e) {
    const err = e as { statusCode?: number, data?: { statusMessage?: string, data?: { needsTerms?: boolean } } }
    if (err.statusCode === 409 && err.data?.data?.needsTerms) emit('wantTerms')
    else note.value = err.statusCode ? (err.data?.statusMessage ?? 'That gift card didn\'t go through.') : 'No signal. Try again when you\'re back online.'
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="mt-3">
    <!-- Always in the page, so screen readers hear what the card paid -->
    <p class="sr-only" role="status">{{ said }}</p>
    <p v-if="said" class="gc-ok">{{ said }}</p>
    <button v-if="!open" type="button" class="gc-link" :disabled="disabled" @click="show">Pay with a gift card</button>
    <form v-else class="gc" novalidate @submit.prevent="payWithCard">
      <label for="gift-code" class="text-sm font-bold">Gift card code</label>
      <div class="mt-1.5 flex gap-2">
        <input id="gift-code" ref="input" v-model="typed" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="24" placeholder="SNX-…" :aria-invalid="note ? 'true' : undefined" :aria-describedby="note ? 'gift-code-note' : 'gift-code-help'">
        <button type="submit" class="gc-btn" :disabled="busy || disabled">{{ busy ? 'Checking…' : 'Use it' }}</button>
      </div>
      <p v-if="note" id="gift-code-note" class="mt-1.5 text-sm font-semibold text-ds-danger" role="alert">{{ note }}</p>
      <p v-else id="gift-code-help" class="mt-1.5 text-[0.8125rem] text-theme-muted">It pays what's due now, up to what's on the card. Anything left stays on it.</p>
    </form>
  </div>
</template>

<style scoped>
.gc-link { padding: 0.25rem 0; font-size: 0.875rem; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; color: var(--ds-ink); }
.gc input { flex: 1; min-width: 0; height: 3rem; padding: 0 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-m); background: var(--ds-surface-raised); font-size: 1rem; letter-spacing: 0.06em; text-transform: uppercase; color: var(--ds-ink); }
.gc input:focus-visible { outline: 2px solid var(--ds-focus); outline-offset: 2px; }
.gc input[aria-invalid='true'] { border-color: var(--ds-danger); }
.gc-btn { flex: none; min-height: 3rem; padding: 0 1.125rem; border-radius: 999px; background: var(--theme-accent); color: var(--theme-accent-ink); font-size: 0.9375rem; font-weight: 800; }
.gc-btn:disabled { opacity: 0.7; }
.gc-ok { padding: 0.625rem 0.875rem; border-radius: var(--ds-radius-m); background: var(--ds-surface-tint); font-size: 0.875rem; }
</style>
