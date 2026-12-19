<script setup lang="ts">
/**
 * A gift card's own page (#62, D170): opened from the link the card was sent
 * with, to forward or print. Shows who it's for and from, the message, what's
 * left and until when, and the code once Paystack has confirmed the payment
 * (the page checks again for a minute after Paystack sends the buyer back).
 * Never the buyer's contact. Not indexed. A guest page: no Nuxt UI, no i18n.
 */
// Money as guest pages write it: GH₵1,500, pesewas only when there are some
const cedis = (p: number | null | undefined) => formatCedis(p) ?? ''
definePageMeta({ layout: 'guest', auth: false })
useThemeSkin(null)
const appName = useRuntimeConfig().public.appName || 'Senchi Experiences'
const route = useRoute()
const token = String(route.params.token ?? '')

interface Card { taxes?: { lines: Array<{ label: string, rateBp: number, amountPesewas: number }>, more: boolean } | null, status: string, code: string | null, amountPesewas: number, balancePesewas: number, validUntil: string, recipientName: string | null, note: string | null, fromName: string | null, uses: Array<{ kind: string, amountPesewas: number, bookingCode: string | null, at: string }> }
const { data: card, error, refresh } = await useFetch<Card>(`/api/gift/${token}`, { key: `gift-${token.slice(0, 12)}` })
if (error.value || !card.value) throw createError({ statusCode: 404, statusMessage: 'Gift card not found', fatal: true })
const c = computed(() => card.value!)
useSeoMeta({ title: `Gift card · ${appName}`, robots: 'noindex, nofollow' })
useHead({ meta: [{ name: 'referrer', content: 'no-referrer' }] })

// Back from Paystack: the card is made when Paystack confirms, usually within seconds
let poll: ReturnType<typeof setTimeout> | undefined
onMounted(() => {
  let tries = 0
  const again = async () => {
    if (c.value.status !== 'pending' || tries++ > 12) return
    await refresh()
    poll = setTimeout(again, 5000)
  }
  poll = setTimeout(again, 3000)
})
onBeforeUnmount(() => clearTimeout(poll))

const copied = ref(false)
async function copy() {
  try {
    await navigator.clipboard.writeText(c.value.code ?? '')
    copied.value = true
    setTimeout(() => { copied.value = false }, 2500)
  }
  catch { /* the code is on the page */ }
}
const STATUS: Record<string, string> = {
  pending: 'Waiting for Paystack to confirm the payment. This page updates by itself.',
  failed: 'This payment didn\'t go through, so there is no card. Nothing was kept.',
  mismatch: 'Paystack took a different amount from this card\'s, so no card was made. 82Brands has been told and will put it right: ask on WhatsApp.',
  frozen: 'This card is on hold. Ask on WhatsApp about it.',
  refunding: 'This card is being refunded to the buyer.',
  refunded: 'This card was refunded to the buyer.',
  expired: 'This card has run out of time.'
}
</script>

<template>
  <article class="mx-auto max-w-xl px-4 pb-24 pt-8">
    <section class="giftcard" aria-label="Gift card">
      <p class="text-sm font-bold uppercase tracking-wider">Gift card</p>
      <p class="mt-1 font-heading text-4xl">{{ cedis(c.balancePesewas || c.amountPesewas) }}</p>
      <p v-if="c.recipientName" class="mt-3 text-lg">For {{ c.recipientName }}<template v-if="c.fromName">, from {{ c.fromName }}</template></p>
      <p v-if="c.note" class="mt-2 italic">"{{ c.note }}"</p>
      <template v-if="c.code">
        <p class="code mt-5"><span class="sr-only">Code: </span>{{ c.code }}</p>
        <button type="button" class="copy mt-3" @click="copy">{{ copied ? 'Copied' : 'Copy code' }}</button>
        <p class="sr-only" role="status">{{ copied ? 'Code copied' : '' }}</p>
      </template>
    </section>

    <p v-if="STATUS[c.status]" class="notice mt-4" role="status">{{ STATUS[c.status] }}</p>
    <div v-else class="mt-5 space-y-2 text-base">
      <p><b>{{ cedis(c.balancePesewas) }}</b> left of {{ cedis(c.amountPesewas) }}. <template v-if="c.validUntil >= '9999-01-01'">It never runs out.</template><template v-else>Use it by <b>{{ new Date(`${c.validUntil}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) }}</b>.</template></p>
      <TaxLines :taxes="c.taxes" />
      <p>Plan a day or a stay, book it, then tap <b>Pay with a gift card</b> on the booking page. Whatever's left stays on the card.</p>
      <NuxtLink to="/" class="btn is-main mt-4 w-full">Plan a trip</NuxtLink>
    </div>
    <ul v-if="c.uses.length" class="mt-6 space-y-1 border-t border-theme-border pt-3 text-[0.8125rem]">
      <li v-for="u in c.uses" :key="u.at" class="flex justify-between gap-3"><span>{{ u.kind === 'spend' ? 'Paid' : 'Refunded onto the card' }}<template v-if="u.bookingCode"> · {{ u.bookingCode }}</template></span><span>{{ cedis(Math.abs(u.amountPesewas)) }}</span></li>
    </ul>
    <p class="mt-6 text-[0.8125rem] text-theme-muted">Keep the code safe: whoever has it can spend it. It can't be swapped for cash.</p>
  </article>
</template>

<style scoped>
.giftcard { padding: 1.5rem; border-radius: var(--ds-radius-l); background: var(--theme-accent); color: var(--theme-accent-ink); }
.code { padding: 0.75rem; border: 2px dashed currentColor; border-radius: var(--ds-radius-m); text-align: center; font-size: 1.25rem; font-weight: 800; letter-spacing: 0.1em; }
.copy { min-height: 2.75rem; padding: 0 1rem; border: 1px solid currentColor; border-radius: 999px; font-size: 0.875rem; font-weight: 800; }
.copy:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
.notice { padding: 0.875rem; border-radius: var(--ds-radius-l); background: var(--ds-surface-tint); }
.btn { display: flex; align-items: center; justify-content: center; min-height: 3.25rem; padding: 0 1rem; border-radius: 999px; font-size: 1rem; font-weight: 800; }
.btn.is-main { background: var(--theme-accent); color: var(--theme-accent-ink); }
</style>
