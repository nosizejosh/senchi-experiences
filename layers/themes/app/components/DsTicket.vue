<script setup lang="ts">
/**
 * Ticket (design system, #1072): the one place a ticket's notches and
 * perforation are drawn. Occasion tickets and every pass use it.
 *
 * The rule: a ticket's edge is one unbroken outline that goes round each
 * notch. Nothing is ever drawn across a notch. The notch is a real hole (a
 * mask), so whatever is behind the ticket shows through: white, a tint, an
 * occasion's colour or a photo.
 *
 * Pure CSS, no JavaScript: safe inside `hydrate-never` sections (#248).
 *
 * The page sets the look on the ticket with custom properties:
 *   --tk-fill    the ticket's colour (default: surface-raised)
 *   --tk-line    the outline, outlined tickets only (default: line)
 *   --tk-edge    the outline's width (default 1px; 3px marks the ticket in hand)
 *   --tk-perf    the perforation (default: the outline's colour)
 *   --tk-stub    the stub's width (default 72px)
 *   --tk-radius  the corners (default radius-l)
 *   --tk-notch   the notch's radius (default 8px)
 *
 * With no `stub` slot there is nothing to tear off, so there is no
 * perforation and no notch. The mask clips anything hanging outside the
 * ticket: keep focus rings inside it.
 */
withDefaults(defineProps<{
  /** The element: `li` in a list of tickets, `section` for a pass */
  as?: string
  /** `outlined`: a hairline on the page's own colour. `filled`: a solid ticket on any ground */
  variant?: 'outlined' | 'filled'
  /** Which side the stub tears off */
  stub?: 'start' | 'end'
}>(), { as: 'div', variant: 'outlined', stub: 'start' })
</script>

<template>
  <component :is="as" class="ds-ticket" :data-variant="variant" :data-stub="$slots.stub ? stub : 'none'">
    <div v-if="$slots.stub && stub === 'start'" class="ds-ticket-stub">
      <slot name="stub" />
    </div>
    <div class="ds-ticket-main">
      <slot />
    </div>
    <slot name="aside" />
    <div v-if="$slots.stub && stub === 'end'" class="ds-ticket-stub">
      <slot name="stub" />
    </div>
  </component>
</template>

<style scoped>
.ds-ticket {
  --_notch: var(--tk-notch, 8px);
  --_stub: var(--tk-stub, 72px);
  --_edge: var(--tk-edge, 1px);
  --_line: var(--tk-line, var(--ds-line));
  --_fill: var(--tk-fill, var(--ds-surface-raised));
  --_radius: var(--tk-radius, var(--ds-radius-l));
  /* The notch sits on the middle of the 2px perforation */
  --_x: calc(var(--_stub) - 1px);
  position: relative;
  display: flex;
  isolation: isolate;
  padding: var(--_edge);
  border-radius: var(--_radius);
  background: var(--_line);
  /* Two halves, each with its own hole, so no mask-composite is needed */
  -webkit-mask:
    radial-gradient(circle var(--_notch) at var(--_x) 0, #0000 calc(100% - 0.5px), #000) top / 100% 51% no-repeat,
    radial-gradient(circle var(--_notch) at var(--_x) 100%, #0000 calc(100% - 0.5px), #000) bottom / 100% 51% no-repeat;
  mask:
    radial-gradient(circle var(--_notch) at var(--_x) 0, #0000 calc(100% - 0.5px), #000) top / 100% 51% no-repeat,
    radial-gradient(circle var(--_notch) at var(--_x) 100%, #0000 calc(100% - 0.5px), #000) bottom / 100% 51% no-repeat;
}
/* Outlined: the fill sits one hairline inside, with a hole one hairline wider, so the outline follows the notch */
.ds-ticket::before {
  --_r: calc(var(--_notch) + var(--_edge));
  --_bx: calc(var(--_x) - var(--_edge));
  content: "";
  position: absolute;
  inset: var(--_edge);
  z-index: -1;
  border-radius: calc(var(--_radius) - var(--_edge));
  background: var(--_fill);
  -webkit-mask:
    radial-gradient(circle var(--_r) at var(--_bx) calc(0px - var(--_edge)), #0000 calc(100% - 0.5px), #000) top / 100% 51% no-repeat,
    radial-gradient(circle var(--_r) at var(--_bx) calc(100% + var(--_edge)), #0000 calc(100% - 0.5px), #000) bottom / 100% 51% no-repeat;
  mask:
    radial-gradient(circle var(--_r) at var(--_bx) calc(0px - var(--_edge)), #0000 calc(100% - 0.5px), #000) top / 100% 51% no-repeat,
    radial-gradient(circle var(--_r) at var(--_bx) calc(100% + var(--_edge)), #0000 calc(100% - 0.5px), #000) bottom / 100% 51% no-repeat;
}
.ds-ticket[data-variant="filled"] { --_edge: 0px; background: var(--_fill); }
.ds-ticket[data-variant="filled"]::before { content: none; }
.ds-ticket[data-stub="end"] { --_x: calc(100% - var(--_stub) + 1px); }
.ds-ticket[data-stub="none"], .ds-ticket[data-stub="none"]::before { -webkit-mask: none; mask: none; }
.ds-ticket-stub {
  width: calc(var(--_stub) - var(--_edge));
  flex: none;
  display: grid;
  box-sizing: border-box;
  border-inline-end: 2px dashed var(--tk-perf, var(--_line));
}
.ds-ticket[data-stub="end"] > .ds-ticket-stub { border-inline-end: 0; border-inline-start: 2px dashed var(--tk-perf, var(--_line)); }
.ds-ticket-main { flex: 1; min-width: 0; }
</style>
