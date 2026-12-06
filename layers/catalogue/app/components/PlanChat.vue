<script setup lang="ts">
/**
 * The chat start (#111, chosen 6 Dec): under the live pass, I ask one thing
 * at a time and the answers arrive as tiles, one after another, as if I'm
 * typing them. The guest taps one or types or says their own in the talk
 * box (each tap a tiny buzz where the phone allows, #113). The page applies each answer to the plan (date, group, stops), so it
 * shows on the pass at once. docs/code/27-planner.md, "The chat start".
 */
interface Line { from: 'me' | 'buddy', text: string }
interface ChatTile { label: string, sub?: string }

defineProps<{
  thread: Line[]
  tiles: ChatTile[]
  /** The question the tiles answer, for screen readers */
  question: string
  typing: boolean
  /** "Exactly how many?" after a range tile */
  exact: { value: number, min: number, max: number } | null
}>()
const emit = defineEmits<{ pick: [index: number], exact: [value: number], step: [delta: number] }>()
// A tiny buzz on phones that allow it, in the occasion's mood (#113)
const buzz = useBuzz()
const pick = (i: number) => { buzz('pick'); emit('pick', i) }
</script>

<template>
  <div class="chat">
    <div class="flex flex-col gap-3" role="log" aria-live="polite" aria-label="Planning with me">
      <div v-for="(l, i) in thread" :key="i" :class="l.from === 'me' ? 'me' : 'buddy'">
        <span v-if="l.from === 'buddy'" class="orb" aria-hidden="true" />
        <span class="say"><span class="sr-only">{{ l.from === 'me' ? 'You: ' : 'Me: ' }}</span>{{ l.text }}</span>
      </div>
      <div v-if="typing" class="buddy">
        <span class="orb" aria-hidden="true" />
        <span class="say dots"><span class="sr-only">Typing</span><i /><i /><i /></span>
      </div>
    </div>
    <div v-if="exact && !typing" class="exact" role="group" aria-label="Exactly how many of you">
      <button type="button" class="step" :disabled="exact.value <= exact.min" :aria-label="`One fewer: ${exact.value - 1}`" @click="emit('step', -1)">−</button>
      <span class="text-2xl font-extrabold tabular-nums" aria-live="polite">{{ exact.value }}</span>
      <button type="button" class="step" :disabled="exact.value >= exact.max" :aria-label="`One more: ${exact.value + 1}`" @click="emit('step', 1)">+</button>
      <button type="button" class="ok" @click="emit('exact', exact.value)">That's us</button>
    </div>
    <div v-else-if="tiles.length && !typing" class="tiles" role="group" :aria-label="question">
      <!-- Tiles arrive one after another in the occasion's mood (#113: m-arrive, --i) -->
      <div v-for="(t, i) in tiles" :key="`${question}-${t.label}`" class="m-arrive" :style="{ '--i': i }">
        <button type="button" class="tile m-press" @click="pick(i)">
          <span class="block text-base font-extrabold leading-tight">{{ t.label }}</span>
          <span v-if="t.sub" class="mt-0.5 block text-[0.8125rem] font-semibold text-ds-ink-muted">{{ t.sub }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.chat { margin-top: 1.25rem; }
.buddy { display: flex; align-items: flex-start; gap: 0.625rem; }
.me { display: flex; justify-content: flex-end; }
.orb { flex: none; width: 1.875rem; height: 1.875rem; border-radius: 999px; background: radial-gradient(circle at 35% 30%, #fbe3b0 0%, var(--ds-sun) 42%, var(--ds-mango) 100%); }
.say { max-width: 18.5rem; padding: 0.625rem 0.875rem; border: 1px solid var(--ds-line); border-radius: 0.375rem 1.25rem 1.25rem 1.25rem; background: var(--ds-surface-raised); color: var(--ds-ink); font-size: 0.9375rem; line-height: 1.4; }
.me .say { max-width: 15rem; border-color: transparent; border-radius: 1.25rem 1.25rem 0.375rem 1.25rem; background: var(--theme-accent); color: var(--theme-accent-ink); font-weight: 600; }
.dots { display: inline-flex; gap: 4px; padding: 0.875rem; }
.dots i { width: 7px; height: 7px; border-radius: 999px; background: var(--ds-line-strong); animation: blink 1s infinite; }
.dots i:nth-child(3) { animation-delay: 0.15s; }
.dots i:nth-child(4) { animation-delay: 0.3s; }
.tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.625rem; margin: 0.75rem 0 0 2.5rem; }
.tile { display: flex; flex-direction: column; justify-content: flex-end; width: 100%; min-height: 5.5rem; padding: 0.75rem 0.875rem; border: 1px solid var(--ds-line); border-radius: var(--ds-radius-l); background: var(--ds-surface-raised); color: var(--ds-ink); text-align: left; box-shadow: 0 2px 10px rgb(34 34 34 / 0.07); }
.tile:hover { border-color: var(--ds-ink); }
.exact { display: flex; align-items: center; gap: 0.75rem; margin: 0.75rem 0 0 2.5rem; padding: 0.5rem 0.5rem 0.5rem 1rem; border-radius: 999px; background: var(--ds-surface-raised); }
.step { display: grid; place-items: center; width: 2.75rem; height: 2.75rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: var(--ds-surface-raised); font-size: 1.25rem; font-weight: 700; }
.step:disabled { opacity: 0.4; }
.ok { margin-left: auto; height: 2.75rem; padding: 0 1.125rem; border-radius: 999px; background: var(--theme-accent); color: var(--theme-accent-ink); font-weight: 700; }
@keyframes blink { 50% { opacity: 0.3; } }
@media (prefers-reduced-motion: reduce) {
  .dots i { animation: none; }
}
</style>
