<script setup lang="ts">
/**
 * The platform's wordmark (#870, D355): the mark, the name on two lines and
 * the exclamation. The name is text from the settings, so a rename shows here
 * too; the drawing is brandMark.ts. The exclamation is part of the logo, not of the
 * name: it is hidden from screen readers, and on quiet occasions (html's
 * data-motion is "still", D95) the calm mark stands in, one colour and without it.
 * Its classes start with wm-: the header is on every guest page, so a plain name
 * such as `line` would be found by a page's own checks.
 */
import { BRAND_MARK, MARK_BOX, NAME_BANG } from '../../shared/utils/brandMark'
import { nameLines } from '../../shared/utils/siteBrand'

const lines = nameLines(useSiteBrand().name)
const { small, calm } = BRAND_MARK
</script>

<template>
  <span class="wordmark">
    <svg class="wm-mark wm-loud" :viewBox="MARK_BOX" width="32" height="32" aria-hidden="true">
      <g class="wm-people">
        <path :d="small.heads" fill="currentColor" />
        <path :d="small.shoulders" fill="none" stroke="currentColor" :stroke-width="small.stroke" stroke-linecap="round" />
      </g>
      <path class="wm-bang" :d="small.bang" fill="currentColor" />
    </svg>
    <svg class="wm-mark wm-quiet" :viewBox="MARK_BOX" width="32" height="32" aria-hidden="true">
      <path :d="calm.heads" fill="currentColor" />
      <path :d="calm.shoulders" fill="none" stroke="currentColor" :stroke-width="calm.stroke" stroke-linecap="round" />
    </svg>
    <span class="wm-name">
      <template v-for="(line, i) in lines" :key="i">{{ i ? ' ' : '' }}<span class="wm-line">{{ line }}<svg v-if="i === lines.length - 1" class="wm-bang wm-loud" :viewBox="NAME_BANG.box" aria-hidden="true"><path :d="NAME_BANG.path" fill="currentColor" /></svg></span></template>
    </span>
  </span>
</template>

<style scoped>
.wordmark { display: inline-flex; align-items: center; gap: 0.4rem; min-width: 0; color: var(--ds-ink); font-family: "Plus Jakarta Sans", system-ui, sans-serif; font-weight: 800; font-size: 1rem; line-height: 1.05; letter-spacing: -0.045em; word-spacing: 0.05em; }
.wm-mark { flex: none; width: 2.1em; height: 2.1em; }
.wm-people { color: var(--ds-lagoon-deep); }
.wm-bang { color: var(--ds-primary); }
.wm-name { min-width: 0; }
/* clip, not hidden: a long name is cut at the side, and the tails of p and y still show below */
.wm-line { display: block; white-space: nowrap; overflow-x: clip; text-overflow: ellipsis; }
.wm-line .wm-bang { display: inline-block; width: 0.25em; height: 0.75em; margin-left: 0.07em; }
.wm-quiet { display: none; }
:global(html[data-motion="still"] .wordmark .wm-loud) { display: none; }
:global(html[data-motion="still"] .wordmark .wm-quiet) { display: block; }
@media (min-width: 768px) { .wordmark { font-size: 1.1875rem; } }
</style>
