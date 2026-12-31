<script setup lang="ts">
/**
 * The platform's wordmark (#917, D385): the mark and the name on two lines. The
 * name is text from the settings, so a rename shows here too; the drawing is
 * brandMark.ts. The pin is the logo's exclamation, not part of the name, so the
 * mark is hidden from screen readers. On quiet occasions (html's data-motion is
 * "still", D95) it is all ink, the pin too (D420).
 * The line beside the name (#1117, D420), after two dots, finishes its sentence, so "Go" is never
 * read as "leave": one line for most pages, another on quiet occasions, each only
 * when it is set. The look picks one in CSS, because the page says
 * its occasion after the header is drawn. The words are drawn from attributes, so
 * nothing that reads a funeral page's text finds "Have fun" in it. A page that can't
 * say whose trip it is shows none (useNoLine).
 * Its classes start with wm-: the header is on every guest page, so a plain name
 * such as `line` would be found by a page's own checks.
 */
import { BRAND_MARK, MARK_BOX } from '../../shared/utils/brandMark'
import { nameLines } from '../../shared/utils/siteBrand'

const { name, tagline, quietTagline } = useSiteBrand()
const lines = nameLines(name)
const { small } = BRAND_MARK
</script>

<template>
  <span class="wordmark">
    <svg class="wm-mark" :viewBox="MARK_BOX" width="29" height="36" aria-hidden="true">
      <path class="wm-go" :d="small.letter + small.pin" fill="currentColor" />
      <path class="wm-dot" :d="small.dot" fill="currentColor" />
    </svg>
    <span class="wm-name">
      <template v-for="(line, i) in lines" :key="i">{{ i ? ' ' : '' }}<span class="wm-line">{{ line }}</span></template>
    </span>
    <span v-if="tagline || quietTagline" class="wm-tag" :data-line="tagline" :data-quiet-line="quietTagline" />
  </span>
</template>

<style scoped>
.wordmark { display: inline-flex; align-items: center; gap: 0.5em; min-width: 0; color: var(--ds-ink); font-family: "Plus Jakarta Sans", system-ui, sans-serif; font-weight: 800; font-size: 1rem; line-height: 1.05; letter-spacing: -0.045em; word-spacing: 0.05em; }
.wm-mark { flex: none; width: 1.8233em; height: 2.25em; }
.wm-go { color: var(--ds-lagoon-deep); }
.wm-dot { color: var(--ds-primary); }
.wm-name { min-width: 0; }
/* clip, not hidden: a long name is cut at the side, and the tails of p and y still show below */
.wm-line { display: block; white-space: nowrap; overflow-x: clip; text-overflow: ellipsis; }
/* The line, beside the name after two dots: the first in the dot's colour, the second in the pin's. Where words are too long for the room, the line gives way, never the name */
.wm-tag { flex: 0 1000 auto; min-width: 0; display: flex; align-items: center; gap: 0.5em; font-size: 0.75em; line-height: 1.1; letter-spacing: -0.02em; white-space: nowrap; color: var(--ds-lagoon-deep); --dot: var(--ds-primary); }
.wm-tag::before { content: ''; flex: none; width: 0.36em; height: 1.2em; background: radial-gradient(circle closest-side, var(--dot) 92%, transparent) top / 100% 0.36em no-repeat, radial-gradient(circle closest-side, currentcolor 92%, transparent) bottom / 100% 0.36em no-repeat; }
.wm-tag::after { content: attr(data-line); min-width: 0; overflow-x: clip; text-overflow: ellipsis; }
.wm-tag[data-line=""] { display: none; }
:global(html[data-motion="still"] .wordmark .wm-tag) { display: flex; color: var(--ds-ink-muted); --dot: currentcolor; }
:global(html[data-motion="still"] .wordmark .wm-tag::after) { content: attr(data-quiet-line); }
:global(html[data-motion="still"] .wordmark .wm-tag[data-quiet-line=""]) { display: none; }
:global(html[data-no-line] .wordmark .wm-tag.wm-tag) { display: none; }
:global(html[data-motion="still"] .wordmark .wm-mark path) { color: var(--ds-ink); }
/* Not before 1024: between a tablet's two doors the bigger size would cut the name */
@media (min-width: 1024px) { .wordmark { font-size: 1.1875rem; } .wm-tag { font-size: 0.85em; } }
</style>
