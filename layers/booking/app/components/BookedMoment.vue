<script setup lang="ts">
/**
 * The booking confirmed, once (#113, D95): played over the trip hub's pass
 * the first time this phone sees the booking confirmed, in the occasion's
 * mood. Lively: confetti in the brand's fills and white. Easy: a ripple in
 * the pass's own text colour, like water. Crisp: a check, stamped. Still: nothing moves;
 * the pass's own words say it. On top of the mood, the occasion's own
 * signature (#360, D297): caps in the air for a graduation, two rings for a
 * honeymoon (signature.ts). Decorative only (aria-hidden): the pass's
 * headline is what screen readers hear. Gone after a couple of seconds.
 */
import { signatureOf } from '../../../themes/shared/utils/signature'

const props = defineProps<{ mood: MotionMood, occasion?: string | null }>()
const emit = defineEmits<{ done: [] }>()
const kind = computed(() => MOTION[props.mood].booked)

// Twelve pieces in a ring, each flying out a little further than the last
const COLOURS = ['var(--ds-sun)', 'var(--ds-mango)', 'var(--ds-lagoon)', 'var(--ds-hibiscus)', '#ffffff', 'var(--ds-sun)']
const pieces = Array.from({ length: 12 }, (_, i) => {
  const a = (i / 12) * Math.PI * 2 - Math.PI / 2
  const d = 80 + (i % 3) * 22
  return { '--x': `${Math.round(Math.cos(a) * d)}px`, '--y': `${Math.round(Math.sin(a) * d * 0.7)}px`, '--r': `${(i * 67) % 360}deg`, 'background': COLOURS[i % COLOURS.length] }
})

// Still means still, whatever the occasion
const signature = computed(() => kind.value === 'words' ? null : signatureOf(props.occasion))
const pieceStyle = (p: { x: number, y: number, size: number, delayMs?: number }) => ({ '--x': `${p.x}px`, '--y': `${p.y}px`, '--from': `${p.x < 0 ? -90 : 90}px`, 'width': `${p.size}px`, 'height': `${p.size}px`, 'animation-delay': `${p.delayMs ?? 0}ms` })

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
      <template v-if="signature">
        <svg v-for="(p, i) in signature.pieces" :key="`s${i}`" class="sig" :class="`sig-${signature.motion}`" :style="pieceStyle(p)" :data-signature="occasion" viewBox="0 0 24 24"><path :d="p.d" :fill="p.fill" fill-rule="evenodd" /></svg>
      </template>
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
/* The occasion's own (#360). Every one starts and ends unseen, and stays within the pass.
   Properties written out: the build's minifier turns an `animation` with no name into `none` */
.sig { position: absolute; left: 0; top: 0; overflow: visible; animation-duration: 1700ms; animation-timing-function: ease-in-out; animation-fill-mode: both; filter: drop-shadow(0 1px 2px rgb(0 0 0 / 0.35)); }
.sig-toss { animation-name: sig-toss; animation-timing-function: linear; }
@keyframes sig-toss {
  0% { opacity: 0; transform: translate(calc(-50% + var(--x) * .4), 70px) rotate(0); animation-timing-function: cubic-bezier(.1,.7,.4,1); }
  10% { opacity: 1; }
  48% { opacity: 1; transform: translate(calc(-50% + var(--x)), calc(-50% + var(--y))) rotate(200deg); animation-timing-function: cubic-bezier(.6,0,.9,.4); }
  88% { opacity: 1; }
  100% { opacity: 0; transform: translate(calc(-50% + var(--x) * 1.15), 90px) rotate(360deg); }
}
.sig-rise { animation-name: sig-rise; animation-timing-function: ease-out; }
@keyframes sig-rise {
  0% { opacity: 0; transform: translate(calc(-50% + var(--x)), 80px) rotate(-6deg); }
  14% { opacity: 1; }
  50% { transform: translate(calc(-50% + var(--x) + 7px), -30%) rotate(6deg); }
  75% { opacity: 1; }
  100% { opacity: 0; transform: translate(calc(-50% + var(--x)), calc(-50% + var(--y))) rotate(-4deg); }
}
.sig-fly { animation-name: sig-fly; animation-timing-function: cubic-bezier(.3,.1,.3,1); }
@keyframes sig-fly {
  0% { opacity: 0; transform: translate(-150px, -110px) rotate(24deg); }
  15% { opacity: 1; }
  80% { opacity: 1; transform: translate(50px, 6px) rotate(0); }
  100% { opacity: 0; transform: translate(110px, 6px) rotate(0); }
}
.sig-meet { animation-name: sig-meet; }
@keyframes sig-meet {
  0% { opacity: 0; transform: translate(calc(-50% + var(--x) + var(--from)), calc(-50% + var(--y))); }
  20% { opacity: 1; }
  45% { transform: translate(calc(-50% + var(--x)), calc(-50% + var(--y))) scale(1); }
  55% { transform: translate(calc(-50% + var(--x)), calc(-50% + var(--y))) scale(1.12); }
  65%, 85% { opacity: 1; transform: translate(calc(-50% + var(--x)), calc(-50% + var(--y))) scale(1); }
  100% { opacity: 0; transform: translate(calc(-50% + var(--x)), calc(-50% + var(--y))) scale(1); }
}
.sig-glow { animation-name: sig-glow; }
@keyframes sig-glow {
  0% { opacity: 0; transform: translate(calc(-50% + var(--x)), calc(-50% + var(--y) + 26px)) scale(.8); }
  40%, 80% { opacity: 1; transform: translate(calc(-50% + var(--x)), calc(-50% + var(--y))) scale(1); }
  100% { opacity: 0; transform: translate(calc(-50% + var(--x)), calc(-50% + var(--y))) scale(1); }
}
.sig-breathe { animation-name: sig-breathe; animation-duration: 2200ms; }
@keyframes sig-breathe {
  0%, 100% { opacity: 0; transform: translate(-50%, -50%) scale(.7); }
  50% { opacity: 1; transform: translate(-50%, -50%) scale(1.25); }
}
.sig-swing { animation-name: sig-swing; transform-origin: 50% 0; }
@keyframes sig-swing {
  0% { opacity: 0; transform: translate(calc(-50% + var(--x)), calc(-50% + var(--y))) rotate(34deg); }
  15% { opacity: 1; }
  35% { transform: translate(calc(-50% + var(--x)), calc(-50% + var(--y))) rotate(-20deg); }
  55% { transform: translate(calc(-50% + var(--x)), calc(-50% + var(--y))) rotate(10deg); }
  72%, 85% { opacity: 1; transform: translate(calc(-50% + var(--x)), calc(-50% + var(--y))) rotate(0); }
  100% { opacity: 0; transform: translate(calc(-50% + var(--x)), calc(-50% + var(--y))) rotate(0); }
}
@media (prefers-reduced-motion: reduce) {
  .booked-moment { display: none; }
}
:global(html[data-less-motion] .booked-moment) { display: none; }
</style>
