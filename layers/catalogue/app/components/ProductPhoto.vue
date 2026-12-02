<script setup lang="ts">
/**
 * A product photo (#193), or the slot's fallback when there is none or it
 * fails to load. Unsplash photos come at the size the screen needs; lazy
 * unless `eager`. The box keeps its shape while loading, so nothing jumps.
 */
const props = withDefaults(defineProps<{
  photo?: { src: string, alt: string, credit?: string } | null
  /** CSS size hint for the browser, e.g. "16rem" or "(min-width: 768px) 42rem, 100vw" */
  sizes?: string
  /** Decorative where the card's own text already names the product */
  decorative?: boolean
  eager?: boolean
}>(), { photo: null, sizes: '100vw', decorative: false, eager: false })

const failed = ref(false)
watch(() => props.photo?.src, () => { failed.value = false })
const src = computed(() => props.photo ? photoSrc(props.photo.src, 640) : '')
const srcset = computed(() => props.photo ? photoSrcset(props.photo.src, [320, 640, 960, 1280]) ?? undefined : undefined)
</script>

<template>
  <img
    v-if="photo && !failed"
    :src="src"
    :srcset="srcset"
    :sizes="srcset ? sizes : undefined"
    :alt="decorative ? '' : photo.alt"
    :loading="eager ? 'eager' : 'lazy'"
    :fetchpriority="eager ? 'high' : undefined"
    decoding="async"
    class="product-photo"
    @error="failed = true"
  >
  <slot v-else />
</template>

<style scoped>
.product-photo { display: block; width: 100%; height: 100%; object-fit: cover; background: var(--ds-surface-muted); }
</style>
