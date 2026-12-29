<script setup lang="ts">
/**
 * "Make it yours" (#111): the card that ends every row of occasions on the
 * home page, and Tell me's answer when nothing fits. It opens an empty day
 * with the mood set (`/plan?mood=`, D67), the same size as a postcard. A
 * blank postcard: dashed edge, a plus in the mood's colour, my words.
 */
import type { Mood } from '../../shared/utils/occasions'

const props = withDefaults(defineProps<{
  /** The mood the empty day starts in; none is "your own day" */
  mood?: Mood | null
  /** Taller, to match the chosen-mood postcards */
  tall?: boolean
  /** The heading, when the words should name the guest's own idea */
  title?: string
  /** The line under it */
  line?: string
  /** The guest's own words from Tell me: they answer "what for" in the chat (#111) */
  said?: string
  /** Planning with friends (#1131): the planner opens Plan it together once the day has its stops */
  together?: boolean
}>(), { mood: null, tall: false, said: '', title: 'Make it yours', line: 'Start from an empty day and I\'ll build the day with you.' })

const MARK: Record<Mood, { ink: string, ground: string }> = {
  celebrating: { ink: 'var(--ds-hibiscus-deep)', ground: 'var(--ds-surface-tint)' },
  escaping: { ink: 'var(--ds-lagoon-deep)', ground: 'var(--ds-calm)' },
  work: { ink: 'var(--ds-primary)', ground: 'var(--ds-surface-tint)' },
  events: { ink: 'var(--ds-ink)', ground: 'var(--ds-surface-muted)' }
}
const mark = computed(() => MARK[props.mood ?? 'escaping'])
const to = computed(() => {
  const q = new URLSearchParams()
  if (props.mood) q.set('mood', props.mood)
  if (props.said?.trim()) q.set('said', props.said.trim().slice(0, 120))
  if (props.together) q.set('together', '1')
  return `/plan${q.size ? `?${q}` : ''}`
})
</script>

<template>
  <NuxtLink :to="to" class="mine" :class="{ 'is-tall': tall }">
    <span class="plus" :style="{ background: mark.ground, color: mark.ink }" aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14" /></svg>
    </span>
    <span class="name">{{ title }}</span>
    <span class="line">{{ line }}</span>
  </NuxtLink>
</template>

<style scoped>
.mine {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 11.5rem;
  box-sizing: border-box;
  padding: 1rem 1.125rem 1.125rem;
  border: 2px dashed var(--ds-line-strong);
  border-radius: var(--ds-radius-xl);
  background: var(--ds-surface-raised);
  color: var(--ds-ink);
  font-family: var(--ds-font-sans);
  text-decoration: none;
  transition: transform 200ms ease, border-color 200ms ease;
}
.mine.is-tall { min-height: 13.5rem; }
.mine:hover { transform: translateY(-3px); border-color: var(--ds-ink); }
.plus { display: grid; place-items: center; width: 3rem; height: 3rem; border-radius: 999px; }
.name { margin-top: auto; padding-top: 1.5rem; font-size: 1.375rem; font-weight: 800; line-height: 1.1; letter-spacing: -0.02em; }
.line { margin-top: 0.375rem; font-size: 0.875rem; line-height: 1.35; color: var(--ds-ink-muted); }
@media (prefers-reduced-motion: reduce) {
  .mine, .mine:hover { transition: none; transform: none; }
}
</style>
