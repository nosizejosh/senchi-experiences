<script setup lang="ts">
/**
 * One button for a talk box (#213): the mic while the box is empty, a send
 * arrow once there's text, and a pulsing stop while listening, so there is
 * only ever one thing to tap. Used by TellMe and the planner's talk bar.
 * Without speech-to-text in the browser it's always the send arrow, dimmed
 * while the box is empty. Enter sends too (the form's own submit).
 */
const props = withDefaults(defineProps<{
  /** The box has text to send */
  hasText: boolean
  listening: boolean
  /** The browser has speech-to-text */
  supported: boolean
  /** What sending does, for screen readers: "Ask", "Change the plan" */
  sendLabel: string
  /** md (44 px, the planner) or lg (56 px, Tell me) */
  size?: 'md' | 'lg'
}>(), { size: 'md' })
const emit = defineEmits<{ listen: [] }>()

const mode = computed<'stop' | 'send' | 'mic'>(() => props.listening ? 'stop' : props.hasText || !props.supported ? 'send' : 'mic')
const label = computed(() => mode.value === 'stop' ? 'Stop listening' : mode.value === 'mic' ? 'Say it instead of typing' : props.sendLabel)
</script>

<template>
  <button
    :type="mode === 'send' ? 'submit' : 'button'"
    class="talk-btn"
    :class="[`is-${size}`, `is-${mode}`, { 'is-idle': mode === 'send' && !hasText }]"
    :aria-label="label"
    :aria-pressed="mode === 'send' ? undefined : listening"
    :aria-disabled="mode === 'send' && !hasText ? 'true' : undefined"
    @click="mode === 'send' ? undefined : emit('listen')"
  >
    <Transition name="talk-swap" mode="out-in">
      <svg v-if="mode === 'mic'" key="mic" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0" /><path d="M12 17v5" /></svg>
      <svg v-else-if="mode === 'stop'" key="stop" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><rect x="3" y="3" width="12" height="12" rx="3" fill="currentColor" /></svg>
      <svg v-else key="send" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5" /><path d="M5 12l7-7 7 7" /></svg>
    </Transition>
  </button>
</template>

<style scoped>
.talk-btn { flex: none; display: flex; align-items: center; justify-content: center; border-radius: 50%; color: var(--ds-ink); background: radial-gradient(circle at 35% 30%, #fbe3b0 0%, var(--ds-sun) 42%, var(--ds-mango) 100%); transition: background-color 0.2s, box-shadow 0.2s; }
.talk-btn.is-md { width: 2.75rem; height: 2.75rem; }
.talk-btn.is-lg { width: 3.5rem; height: 3.5rem; box-shadow: 0 0 0 6px rgb(242 179 61 / 0.22); }
/* Sending is the main action: the primary colour, or the occasion's accent where the page sets --talk-send */
.talk-btn.is-send { background: var(--talk-send, var(--ds-primary)); color: var(--talk-send-ink, var(--ds-on-primary)); }
.talk-btn.is-send.is-idle { background: var(--ds-surface-muted); color: var(--ds-ink-muted); cursor: default; }
.talk-btn.is-stop { animation: talk-halo 1.4s ease-in-out infinite; }
.talk-btn:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 3px; }
@keyframes talk-halo {
  0%, 100% { box-shadow: 0 0 0 5px rgb(242 179 61 / 0.25), 0 0 0 12px rgb(242 179 61 / 0.1); }
  50% { box-shadow: 0 0 0 9px rgb(242 179 61 / 0.32), 0 0 0 20px rgb(242 179 61 / 0.14); }
}
.talk-swap-enter-active, .talk-swap-leave-active { transition: transform 0.14s ease, opacity 0.14s ease; }
.talk-swap-enter-from { transform: scale(0.5) rotate(-45deg); opacity: 0; }
.talk-swap-leave-to { transform: scale(0.5) rotate(45deg); opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  .talk-btn.is-stop { animation: none; box-shadow: 0 0 0 6px rgb(242 179 61 / 0.35); }
  .talk-swap-enter-active, .talk-swap-leave-active { transition: none; }
}
</style>
