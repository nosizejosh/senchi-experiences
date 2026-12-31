<script setup lang="ts">
/**
 * The guest's own referral code (#62, D171), once they've earned one: a
 * friend gets money off their first booking, and the guest gets a gift card
 * once the friend's trip is done. Shared on WhatsApp in a tap. A guest page:
 * no Nuxt UI, no i18n.
 */
// Money as guest pages write it: GH₵1,500, pesewas only when there are some
const cedis = (p: number | null | undefined) => formatCedis(p) ?? ''
const props = defineProps<{ referral: { code: string, friendOffPesewas: number, friendMinPesewas: number, rewardPesewas: number, rewardFalls?: boolean } }>()
const site = String(useRuntimeConfig().public.baseURL || '').replace(/\/$/, '')
const siteName = useSiteBrand().name
const message = computed(() => `Use my code ${props.referral.code} for ${cedis(props.referral.friendOffPesewas)} off your first trip with ${siteName}${props.referral.friendMinPesewas ? ` of ${cedis(props.referral.friendMinPesewas)} or more` : ''}: ${site}/`)
const share = computed(() => `https://wa.me/?text=${encodeURIComponent(message.value)}`)
const copied = ref(false)
async function copy() {
  try {
    await navigator.clipboard.writeText(props.referral.code)
    copied.value = true
    setTimeout(() => { copied.value = false }, 2500)
  }
  catch { /* the code is on the page to read out */ }
}
</script>

<template>
  <div class="card text-sm">
    <h3 class="font-extrabold">Send a friend your code</h3>
    <p class="mt-1">A friend gets {{ cedis(referral.friendOffPesewas) }} off their first trip<template v-if="referral.friendMinPesewas"> of {{ cedis(referral.friendMinPesewas) }} or more</template>. Once they've been, I send you a {{ cedis(referral.rewardPesewas) }} gift card<template v-if="referral.rewardFalls">, or a smaller one if part of their trip is refunded</template>.</p>
    <p class="ref-code mt-3"><span class="sr-only">Your code: </span>{{ referral.code }}</p>
    <div class="mt-3 flex gap-2">
      <a :href="share" target="_blank" rel="noopener" class="ref-btn is-main">Share on WhatsApp<span class="sr-only"> (opens WhatsApp)</span></a>
      <button type="button" class="ref-btn is-quiet" @click="copy">{{ copied ? 'Copied' : 'Copy code' }}</button>
    </div>
    <p class="sr-only" role="status">{{ copied ? 'Code copied' : '' }}</p>
  </div>
</template>

<style scoped>
.ref-code { padding: 0.75rem; border: 2px dashed var(--ds-line-strong); border-radius: var(--ds-radius-m); text-align: center; font-size: 1.375rem; font-weight: 800; letter-spacing: 0.12em; }
.ref-btn { display: flex; flex: 1; align-items: center; justify-content: center; min-height: 3rem; padding: 0 0.875rem; border-radius: 999px; font-size: 0.875rem; font-weight: 800; }
.ref-btn.is-main { background: var(--theme-accent); color: var(--theme-accent-ink); }
.ref-btn.is-quiet { border: 1px solid var(--ds-line-strong); background: var(--ds-surface-raised); color: var(--ds-ink); }
</style>
