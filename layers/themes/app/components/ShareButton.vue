<script setup lang="ts">
/**
 * Share a page or a plan (#96): the phone's own share sheet (WhatsApp and
 * the rest) where there is one; otherwise copy the link and say so, or open
 * WhatsApp if copying isn't allowed. Plain markup for guest pages (#243).
 */
const props = withDefaults(defineProps<{
  /** What to share; the page's own address when left out */
  url?: string | (() => string)
  title: string
  /** One line to go with the link */
  text?: string
  label?: string
}>(), { url: undefined, text: '', label: 'Share' })
const emit = defineEmits<{ shared: [how: 'sheet' | 'copied' | 'whatsapp'] }>()
const toast = useGuestToast()

async function share() {
  const url = typeof props.url === 'function' ? props.url() : (props.url ?? location.href)
  if (navigator.share) {
    try {
      await navigator.share({ title: props.title, text: props.text || undefined, url })
      emit('shared', 'sheet')
    }
    catch {
      // Closed without sharing: nothing to say
    }
    return
  }
  try {
    await navigator.clipboard.writeText(url)
    toast.add({ title: 'Link copied. Paste it in WhatsApp or anywhere.' })
    emit('shared', 'copied')
  }
  catch {
    window.open(`https://wa.me/?text=${encodeURIComponent(`${props.text ? `${props.text} ` : ''}${url}`)}`, '_blank', 'noopener')
    emit('shared', 'whatsapp')
  }
}
</script>

<template>
  <button type="button" class="share-btn" @click="share">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7" /><path d="M12 3v13" /><path d="m7 8 5-5 5 5" /></svg>
    <span>{{ label }}</span>
  </button>
</template>

<style scoped>
.share-btn { display: inline-flex; align-items: center; gap: 0.375rem; min-height: 44px; padding: 0 0.875rem; border: 1px solid var(--theme-border, var(--ds-line)); border-radius: 999px; background: var(--theme-bg, var(--ds-surface-raised)); color: var(--theme-ink, var(--ds-ink)); font-size: 0.875rem; font-weight: 700; }
.share-btn:focus-visible { outline: 2px solid var(--theme-accent, var(--ds-primary)); outline-offset: 2px; }
</style>
