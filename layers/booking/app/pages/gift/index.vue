<script setup lang="ts">
/**
 * Buy a gift card (#62, D170). The amounts on sale come from the settings
 * (System → Gift cards and codes); the server checks the amount again and
 * sends the buyer to Paystack. The card and its code are made only after
 * Paystack confirms the payment, then sent where the buyer asked. A guest
 * page: no Nuxt UI, no i18n, server-rendered (D52, D58).
 */
import type { CardSaleRates } from '../../../../catalogue/shared/utils/tax'
// Money as guest pages write it: GH₵1,500, pesewas only when there are some
const cedis = (p: number | null | undefined) => formatCedis(p) ?? ''
definePageMeta({ layout: 'guest', auth: false })
useThemeSkin(null)
const seller = useRuntimeConfig().public.sellerName as string
const appName = useRuntimeConfig().public.appName || 'Senchi Experiences'
useSeoMeta({
  title: `Gift cards · ${appName}`,
  description: 'Give a day or a stay at Senchi: a gift card they spend on any trip, sent by email or text.'
})

interface Sale { selling: boolean, presetsPesewas: number[], minPesewas: number, maxPesewas: number, validMonths: number, refundDays: number, /** Cards taxed at the sale (#568, D215) */ saleTax?: CardSaleRates | null }
const { data: sale } = await useFetch<Sale>('/api/gift/buy', { key: 'gift-sale' })

const amount = ref<number | null>(sale.value?.presetsPesewas[1] ?? sale.value?.presetsPesewas[0] ?? null)
const other = ref('')
const recipientName = ref('')
const fromName = ref('')
const note = ref('')
const sendTo = ref('')
const busy = ref(false)
const problem = ref<string | null>(null)
const otherOpen = ref(false)

const chosen = computed(() => otherOpen.value ? Math.round(Number(other.value.replace(/[^0-9.]/g, '')) * 100) : amount.value)
// The taxes in the chosen amount when cards are taxed at the sale (#568, D215): shown before paying
const saleTaxes = computed(() => chosen.value ? cardSaleTaxes(chosen.value, sale.value?.saleTax) : null)
function pick(p: number) {
  otherOpen.value = false
  amount.value = p
}
async function buy() {
  problem.value = null
  const s = sale.value
  if (!s) return
  if (!chosen.value || chosen.value % 100 !== 0 || chosen.value < s.minPesewas || chosen.value > s.maxPesewas) {
    problem.value = `Choose a whole amount from ${cedis(s.minPesewas)} to ${cedis(s.maxPesewas)}.`
    return
  }
  if (!recipientName.value.trim() || !fromName.value.trim()) {
    problem.value = 'Say who it\'s for and who it\'s from.'
    return
  }
  if (sendTo.value.trim().length < 5) {
    problem.value = 'Give an email or a Ghana mobile number to send the card to.'
    return
  }
  busy.value = true
  try {
    const r = await $fetch<{ authorizationUrl: string }>('/api/gift', { method: 'POST', body: { amountPesewas: chosen.value, recipientName: recipientName.value, fromName: fromName.value, note: note.value || undefined, sendTo: sendTo.value } })
    window.location.assign(r.authorizationUrl)
  }
  catch (e) {
    const err = e as { statusCode?: number, data?: { statusMessage?: string } }
    problem.value = err.statusCode ? (err.data?.statusMessage ?? 'I couldn\'t open the payment just now.') : 'No signal. Try again when you\'re back online.'
    busy.value = false
  }
}
</script>

<template>
  <article class="gift mx-auto max-w-xl px-4 pb-24 pt-8">
    <h1 class="font-heading text-3xl leading-tight">Give a day at the lake</h1>
    <p class="mt-2 text-base">A gift card they spend on any day or stay here, whenever suits them. Part of it can be kept for another trip.</p>

    <template v-if="sale?.selling">
      <form class="mt-6 space-y-5" novalidate @submit.prevent="buy">
        <fieldset>
          <legend class="text-sm font-bold">How much</legend>
          <div class="mt-2 flex flex-wrap gap-2">
            <button v-for="p in sale.presetsPesewas" :key="p" type="button" class="chip" :aria-pressed="!otherOpen && amount === p" @click="pick(p)">{{ cedis(p) }}</button>
            <button type="button" class="chip" :aria-pressed="otherOpen" @click="otherOpen = true">Another amount</button>
          </div>
          <label v-if="otherOpen" class="field mt-3">Amount in cedis, {{ cedis(sale.minPesewas) }} to {{ cedis(sale.maxPesewas) }}<input v-model="other" type="text" inputmode="numeric" autocomplete="off" maxlength="7" placeholder="400"></label>
        </fieldset>
        <label class="field">Who it's for<input v-model="recipientName" type="text" autocomplete="off" maxlength="60" placeholder="Esi"></label>
        <label class="field">From<input v-model="fromName" type="text" autocomplete="name" maxlength="60" placeholder="Your name"></label>
        <label class="field">A message (optional)<textarea v-model="note" rows="3" maxlength="300" placeholder="Happy birthday!" /></label>
        <label class="field">Send it to (their email or Ghana mobile, or yours to hand over)<input v-model="sendTo" type="text" autocomplete="off" maxlength="200" placeholder="esi@example.com or 024 123 4567"></label>
        <p v-if="problem" class="text-sm font-semibold text-ds-danger" role="alert">{{ problem }}</p>
        <TaxLines :taxes="saleTaxes" />
        <button type="submit" class="btn is-main w-full" :disabled="busy">{{ busy ? 'Opening Paystack…' : `Pay ${chosen && chosen > 0 ? cedis(chosen) : ''}` }}</button>
      </form>
      <ul class="terms mt-6 space-y-1.5 text-[0.8125rem] text-theme-muted">
        <li>{{ sale.validMonths ? `Use it within ${sale.validMonths} months` : 'It never runs out' }}, on any day or stay sold here.</li>
        <li>It's not cash: it can't be swapped for money or moved to someone else's card.</li>
        <li v-if="sale.refundDays">Changed your mind? A card not used at all can be refunded within {{ sale.refundDays }} days. Ask on WhatsApp.</li>
        <li>Keep the code safe: whoever has it can spend it.</li>
        <li>Sold by {{ seller }}. Payment by Paystack (mobile money or card). See the <NuxtLink to="/terms" class="font-semibold underline underline-offset-2">booking terms</NuxtLink> and the <NuxtLink to="/privacy" class="font-semibold underline underline-offset-2">privacy notice</NuxtLink>.</li>
      </ul>
    </template>
    <p v-else class="notice mt-6">Gift cards aren't on sale yet. Ask on WhatsApp and I'll tell you when they are.</p>
  </article>
</template>

<style scoped>
.chip { min-height: 2.75rem; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: var(--ds-surface-raised); font-size: 0.9375rem; font-weight: 700; color: var(--ds-ink); }
.chip[aria-pressed='true'] { border-color: var(--theme-accent); background: var(--theme-accent); color: var(--theme-accent-ink); }
.field { display: flex; flex-direction: column; gap: 0.375rem; font-size: 0.875rem; font-weight: 700; }
.field input, .field textarea { padding: 0.75rem 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-m); background: var(--ds-surface-raised); font-size: 1rem; font-weight: 400; color: var(--ds-ink); }
.field input { height: 3rem; padding-block: 0; }
.field input:focus-visible, .field textarea:focus-visible, .chip:focus-visible { outline: 2px solid var(--ds-focus); outline-offset: 2px; }
.btn { display: flex; align-items: center; justify-content: center; min-height: 3.25rem; padding: 0 1rem; border-radius: 999px; font-size: 1rem; font-weight: 800; }
.btn.is-main { background: var(--theme-accent); color: var(--theme-accent-ink); }
.btn.is-main:disabled { opacity: 0.7; }
.notice { padding: 0.875rem; border-radius: var(--ds-radius-l); background: var(--ds-surface-tint); }
</style>
