<script setup lang="ts">
/**
 * The heart (#229, D51). One tap saves to the list used last (the first
 * makes "My saves") and says where it went, with Change list and Undo; a
 * filled heart takes it off every list. No sign-in, no form. `on-photo`
 * sits over a card's photo; `plain` sits beside a page title with a label.
 */
import type { SavedKind } from '../../shared/utils/savedLists'

const props = withDefaults(defineProps<{ kind?: SavedKind, slug: string, name: string, variant?: 'on-photo' | 'plain' }>(), { kind: 'product', variant: 'on-photo' })
const saved = useSaved()
const sheet = useSaveSheet()
const toast = useToast()
const on = computed(() => saved.ready.value && saved.has(props.kind, props.slug))
const pop = ref(false)

function tap(e: Event) {
  e.preventDefault()
  e.stopPropagation()
  if (on.value) {
    const lists = saved.listsWith(props.kind, props.slug)
    saved.unsave(props.kind, props.slug)
    toast.add({
      id: `saved-${props.slug}`,
      title: `Removed ${props.name} from your saves`,
      duration: 4000,
      actions: [{ label: 'Undo', color: 'neutral', variant: 'outline', onClick: () => { for (const id of lists) saved.save(props.kind, props.slug, id) } }]
    })
    return
  }
  const listId = saved.save(props.kind, props.slug)
  if (!listId) {
    toast.add({ title: 'That list is full. Remove something first.', color: 'warning' })
    return
  }
  pop.value = true
  setTimeout(() => (pop.value = false), 400)
  const listName = saved.state.value.lists.find(l => l.id === listId)?.name ?? FIRST_LIST
  toast.add({
    id: `saved-${props.slug}`,
    title: `Saved to ${listName}`,
    duration: 5000,
    actions: [
      { label: 'Change list', color: 'neutral', variant: 'outline', onClick: () => sheet.open(props.kind, props.slug, props.name) },
      { label: 'Undo', color: 'neutral', variant: 'ghost', onClick: () => saved.unsave(props.kind, props.slug, listId) }
    ]
  })
}
</script>

<template>
  <button
    type="button"
    class="heart"
    :class="[`is-${variant}`, { 'is-on': on, 'is-pop': pop }]"
    :aria-pressed="on"
    :aria-label="on ? `Remove ${name} from saved` : `Save ${name}`"
    @click="tap"
  >
    <svg viewBox="0 0 32 32" aria-hidden="true" class="heart-icon"><path d="M16 28c-1-.9-12-8.6-12-16.2C4 7.5 7.2 4.5 11 4.5c2.2 0 4 1.1 5 2.8 1-1.7 2.8-2.8 5-2.8 3.8 0 7 3 7 7.3C28 19.4 17 27.1 16 28z" /></svg>
    <span v-if="variant === 'plain'" class="heart-text">{{ on ? 'Saved' : 'Save' }}</span>
  </button>
</template>

<style scoped>
.heart { display: inline-grid; place-items: center; min-width: 44px; min-height: 44px; border-radius: 999px; color: var(--ds-ink); -webkit-tap-highlight-color: transparent; }
.heart-icon { width: 1.5rem; height: 1.5rem; fill: rgb(0 0 0 / 0.35); stroke: #fff; stroke-width: 2.25; transition: transform 0.15s ease; }
.is-on .heart-icon { fill: var(--ds-hibiscus); }
.is-pop .heart-icon { animation: pop 0.4s ease; }
.heart:active .heart-icon { transform: scale(0.88); }
.is-plain { display: inline-flex; gap: 0.375rem; padding: 0 0.75rem; font-size: 0.875rem; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }
.is-plain .heart-icon { width: 1.25rem; height: 1.25rem; fill: transparent; stroke: var(--ds-ink); stroke-width: 2.5; }
.is-plain.is-on .heart-icon { fill: var(--ds-hibiscus); stroke: var(--ds-hibiscus); }
.is-plain:hover { background: var(--ds-surface-muted); }
.heart:focus-visible { outline: 3px solid var(--ds-focus, var(--ds-ink)); outline-offset: 2px; }
@keyframes pop { 40% { transform: scale(1.3); } 100% { transform: scale(1); } }
@media (prefers-reduced-motion: reduce) { .is-pop .heart-icon { animation: none; } .heart-icon { transition: none; } }
</style>
