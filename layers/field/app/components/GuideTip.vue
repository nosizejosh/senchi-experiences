<script setup lang="ts">
/**
 * Send a tip (#1128): the way into the spotters' tips, which are taken on
 * WhatsApp (#1110, D507). It opens a chat with our number and TIP already
 * written; what follows is theirs. No number set: no card.
 */
import { GUIDE_TIP_WORDS } from '../../shared/utils/guide'

defineProps<{ title: string, text: string }>()
const support = whatsappLink(useRuntimeConfig().public.supportWhatsapp as string | undefined)
const href = support && `${support.split('?')[0]}?text=${encodeURIComponent(GUIDE_TIP_WORDS)}`
</script>

<template>
  <section v-if="href" class="flex flex-col gap-2 rounded-ds-xl bg-ds-surface-tint p-5 text-ds-ink">
    <h2 class="font-heading text-xl font-bold leading-snug tracking-[-0.3px]">{{ title }}</h2>
    <p>{{ text }}</p>
    <a :href="href" target="_blank" rel="noopener" class="tip">Send a tip<span class="sr-only"> on WhatsApp (opens WhatsApp)</span></a>
  </section>
</template>

<style scoped>
.tip { display: flex; align-items: center; justify-content: center; min-height: 52px; margin-top: 0.5rem; padding: 0 1.25rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-m); background: var(--ds-surface-raised); font-weight: 700; }
.tip:hover { border-color: var(--ds-ink); }
.tip:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
