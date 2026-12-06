<script setup lang="ts">
/**
 * See it move (#113, D95): an occasion's short clip, loaded only after the
 * guest taps the button, silent, looping over the hero photo until Pause.
 * It pauses when scrolled out of view and plays again when back. Never
 * shown when the guest is light on data (heroMode).
 */
defineProps<{ src: string, seconds: number }>()
const emit = defineEmits<{ stop: [] }>()
const video = ref<HTMLVideoElement | null>(null)
let seen: IntersectionObserver | null = null

onMounted(() => {
  const v = video.value
  if (!v) return
  v.play().catch(() => emit('stop'))
  seen = new IntersectionObserver(([e]) => {
    if (!e) return
    if (e.isIntersecting) v.play().catch(() => {})
    else v.pause()
  })
  seen.observe(v)
})
onBeforeUnmount(() => seen?.disconnect())
</script>

<template>
  <!-- Decorative: the photo's alt text says what it shows, and the button controls it -->
  <video ref="video" class="hero-clip" :src="src" muted loop playsinline preload="auto" aria-hidden="true" :data-seconds="seconds" @error="emit('stop')" />
</template>

<style scoped>
.hero-clip { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
</style>
