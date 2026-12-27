<script setup lang="ts">
/**
 * Ask on WhatsApp (#189): a person to ask, on every guest page. Opens a chat
 * with the support number (site configuration) naming the page the guest is
 * on. Hidden when no number is set.
 */
const config = useRuntimeConfig().public
const number = config.supportWhatsapp as string | undefined
const route = useRoute()
// The server may see http behind the proxy; the browser's own address wins once mounted
const origin = ref(String(config.baseURL || useRequestURL().origin).replace(/\/$/, ''))
onMounted(() => { origin.value = window.location.origin })
const href = computed(() => whatsappLink(number, `${origin.value}${route.path}`))
</script>

<template>
  <a v-if="href" :href="href" target="_blank" rel="noopener" class="ask">
    <UIcon name="i-simple-icons-whatsapp" class="ask-icon" aria-hidden="true" />
    <span class="ask-label">Ask<span class="ask-more"> a person</span></span>
    <span class="sr-only">on WhatsApp (opens WhatsApp)</span>
  </a>
</template>

<style scoped>
.ask { display: inline-flex; align-items: center; gap: 0.375rem; min-height: 2.5rem; padding: 0 0.875rem 0 0.75rem; border: 1px solid var(--theme-border); border-radius: 999px; background: var(--theme-surface); color: var(--theme-ink); font-size: 0.875rem; font-weight: 700; white-space: nowrap; }
.ask:hover { border-color: var(--theme-ink); }
.ask-icon { width: 1.125rem; height: 1.125rem; color: #1f8a4c; }
/* Up to 429 px it says Ask, so the name and its line fit whole (D420) */
@media (max-width: 429px) { .ask-more { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; } }
/* The smallest phones (360 px) keep the WhatsApp icon only, so the header fits beside Saved (#229); the words stay for screen readers */
@media (max-width: 379px) { .ask-label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; } }
</style>
