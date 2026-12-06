<script setup lang="ts">
/**
 * The booking confirmed, once (#113, D95): played over the trip hub's pass
 * the first time this phone sees the booking confirmed, in the occasion's
 * mood. Lively: confetti in the brand's fills and white. Easy: a ripple in
 * the pass's own text colour, like water. Crisp: a check, stamped. Still: nothing moves;
 * the pass's own words say it. Decorative only (aria-hidden): the pass's
 * headline is what screen readers hear. Gone after a couple of seconds.
 */
const props = defineProps<{ mood: MotionMood }>()
const emit = defineEmits<{ done: [] }>()
const kind = computed(() => MOTION[props.mood].booked)

// Twelve pieces in a ring, each flying out a little further than the last
const COLOURS = ['var(--ds-sun)', 'var(--ds-mango)', 'var(--ds-lagoon)', 'var(--ds-hibiscus)', '#ffffff', 'var(--ds-sun)']
const pieces = Array.from({ length: 12 }, (_, i) => {
  const a = (i / 12) * Math.PI * 2 - Math.PI / 2
  const d = 80 + (i % 3) * 22
  return { '--x': `${Math.round(Math.cos(a) * d)}px`, '--y': `${Math.round(Math.sin(a) * d * 0.7)}px`, '--r': `${(i * 67) % 360}deg`, 'background': COLOURS[i % COLOURS.length] }
})

let done: ReturnType<typeof setTimeout> | undefined
onMounted(() => { done = setTimeout(() => emit('done'), 2400) })
onBeforeUnmount(() => clearTimeout(done))
</script>

<template>
  <div v-if="kind !== 'words'" class="booked-moment" aria-hidden="true">
    <span class="origin">
      <template v-if="kind === 'confetti'">
        <i v-for="(p, i) in pieces" :key="i" class="bit" :style="p" />
      </template>
      <template v-else-if="kind === 'ripple'">
        <i class="ring" />
        <i class="ring ring-2" />
      </template>
      <span v-else class="stamp">
        <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7" /></svg>
      </span>
    </span>
  </div>
</template>

<style scoped>
.booked-moment { position: absolute; inset: 0; z-index: 2; overflow: visible; pointer-events: none; }
.origin { position: absolute; left: 50%; top: 45%; width: 0; height: 0; }
.bit {
  position: absolute; left: 0; top: 0; width: 8px; height: 12px; border-radius: 2px;
  animation: burst 900ms cubic-bezier(.1,.7,.3,1) both;
}
@keyframes burst {
  0% { opacity: 0; transform: translate(-50%, -50%) scale(.3); }
  6%, 70% { opacity: 1; }
  100% { opacity: 0; transform: translate(calc(-50% + var(--x)), calc(-50% + var(--y))) rotate(var(--r)); }
}
.ring {
  position: absolute; left: 0; top: 0; width: 80px; height: 80px; border: 3px solid currentColor; border-radius: 999px;
  animation: ripple 1200ms ease-out both;
}
.ring-2 { animation-delay: 280ms; }
@keyframes ripple {
  from { opacity: 0.7; transform: translate(-50%, -50%) scale(.5); }
  to { opacity: 0; transform: translate(-50%, -50%) scale(2.2); }
}
.stamp {
  position: absolute; left: -32px; top: -32px; display: grid; place-items: center; width: 64px; height: 64px;
  border: 3px solid var(--theme-accent); border-radius: 999px; background: var(--ds-surface-raised); color: var(--theme-accent);
  animation: stamp 1600ms cubic-bezier(.2,0,0,1) both;
}
@keyframes stamp {
  0% { opacity: 0; transform: scale(1.6) rotate(-14deg); }
  16%, 80% { opacity: 1; transform: scale(1) rotate(-6deg); }
  100% { opacity: 0; transform: scale(1) rotate(-6deg); }
}
@media (prefers-reduced-motion: reduce) {
  .booked-moment { display: none; }
}
:global(html[data-less-motion]) .booked-moment { display: none; }
</style>
