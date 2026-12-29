<script setup lang="ts">
/**
 * An occasion as a postcard (#149, D36): the occasion's accent as the card,
 * its accent text colour on top, in the platform's font so the home page
 * reads as one site. The occasion's full look (fonts, ground) is kept for
 * its own page. A small motif by mood: water for escaping and work trips,
 * confetti for celebrating, nothing for events (a funeral, a homecoming); a "Coming soon" card shows its
 * label instead of the motif so the two never collide on narrow cards.
 * Tapped, it grows into its occasion page's hero (view transition, #113).
 */
const props = defineProps<{
  slug: string
  name: string
  tagline?: string | null
  status?: 'bookable' | 'interest'
  tokens: ThemeTokens
  /** Taller card for the chosen-mood view */
  tall?: boolean
  /** Home's "Going with friends?" (#1131): the wish to plan together goes along to its page */
  together?: boolean
}>()

const mood = computed(() => moodOf(props.slug))
const quiet = computed(() => isQuiet(props.slug))
/*
 * The card that grows into its page (#113): only the tapped card takes the hero's
 * view-transition name, so a page showing the same occasion twice (Tell me's row and a
 * tab's row) never has two of one name, which would make the browser skip the transition.
 * Coming back, the card the page grew from takes the name again and the hero shrinks into it.
 * Quiet occasions never take it: their page just fades in.
 */
const morph = useMorphSlug()
const style = computed(() => {
  const t = safeTokens(props.tokens)
  return { 'background': t.accent, 'color': t.accentInk, 'view-transition-name': morph.value === props.slug && !quiet.value ? `oc-${props.slug}` : 'none' }
})
function tapped(e: MouseEvent) {
  if (quiet.value) return
  morph.value = props.slug
  // Named now, before the browser takes its picture of the page as it was
  ;(e.currentTarget as HTMLElement).style.viewTransitionName = `oc-${props.slug}`
}
</script>

<template>
  <NuxtLink :to="`${occasionPath(slug)}${together ? '?together=1' : ''}`" class="postcard" :class="{ 'is-tall': tall, 'is-quiet': quiet }" :style="style" :data-theme="slug" @click="tapped">
    <svg v-if="(mood === 'escaping' || mood === 'work') && status !== 'interest'" class="motif" width="72" height="44" viewBox="0 0 72 44" aria-hidden="true">
      <circle cx="52" cy="14" r="10" fill="var(--ds-sun)" />
      <path d="M0 30c9 0 9-5 18-5s9 5 18 5 9-5 18-5 9 5 18 5v14H0z" fill="currentColor" opacity=".35" />
    </svg>
    <svg v-else-if="mood === 'celebrating' && status !== 'interest'" class="motif" width="72" height="44" viewBox="0 0 72 44" aria-hidden="true">
      <circle cx="12" cy="12" r="5" fill="var(--ds-sun)" />
      <rect x="30" y="4" width="9" height="9" rx="2" fill="currentColor" opacity=".55" transform="rotate(20 34 8)" />
      <circle cx="58" cy="20" r="7" fill="var(--ds-sun)" opacity=".85" />
      <path d="M16 38l10-8 6 10z" fill="currentColor" opacity=".4" />
    </svg>
    <span v-if="status === 'interest'" class="chip">Coming soon</span>
    <span class="name">{{ name }}</span>
    <span v-if="tagline" class="tagline">{{ tagline }}</span>
  </NuxtLink>
</template>

<style scoped>
.postcard {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 11.5rem;
  padding: 1rem 1.125rem 1.125rem;
  overflow: hidden;
  border-radius: var(--ds-radius-xl);
  font-family: var(--ds-font-sans);
  text-decoration: none;
  transition: transform 200ms ease;
}
.postcard.is-tall { min-height: 13.5rem; }
.postcard:hover { transform: translateY(-3px); }
/* Shrinks a little while pressed, in the page's motion mood (#113); quiet occasions only change colour */
.postcard:active { transform: scale(var(--m-press)); transition-duration: 140ms; }
.postcard.is-quiet:active { transform: none; }
.motif { position: absolute; right: 14px; top: 14px; }
.chip {
  align-self: flex-start;
  padding: 3px 10px;
  border-radius: var(--ds-radius-pill);
  background: rgb(255 255 255 / 0.92);
  color: var(--ds-ink);
  font-size: 0.8125rem;
  font-weight: 700;
}
.name {
  margin-top: auto;
  padding-top: 2.5rem;
  font-size: 1.375rem;
  font-weight: 800;
  line-height: 1.1;
  letter-spacing: -0.02em;
}
.tagline { margin-top: 0.375rem; font-size: 0.875rem; line-height: 1.35; }
@media (prefers-reduced-motion: reduce) {
  .postcard, .postcard:hover, .postcard:active { transition: none; transform: none; }
}
</style>
