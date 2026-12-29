<script setup lang="ts">
/** A scout's own part of the manual (#1196, docs/manual/43-scouts.md, "In the field"), from the phone's kept copy, so it opens with no signal */
defineProps<{ html: string }>()
const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <div class="page">
    <header class="bar">
      <button type="button" class="icon" aria-label="Back" @click="emit('close')"><ScoutIcon name="back" /></button>
      <h1 tabindex="-1">Help</h1>
    </header>
    <!-- eslint-disable-next-line vue/no-v-html -- the manual's own Markdown, rendered on the server (docs/code/36) -->
    <article class="help" v-html="html" />
  </div>
</template>

<style scoped>
.help { display: grid; gap: 1rem; font-size: 1rem; line-height: 1.5; }
.help :deep(h2) { margin: 0; }
.help :deep(ol) { display: grid; gap: 0.75rem; padding-left: 1.25rem; list-style: decimal; }
.help :deep(ul) { padding-left: 1.25rem; list-style: disc; }
.help :deep(li::marker) { font-weight: 800; color: var(--ds-primary); }
.help :deep(b), .help :deep(strong) { font-weight: 700; }
/* What the phone says, over what it means: two columns are too narrow to read on a phone */
.help :deep(table), .help :deep(tbody), .help :deep(tr), .help :deep(td) { display: block; }
.help :deep(thead) { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.help :deep(table) { overflow: hidden; border: 1px solid var(--ds-line); border-radius: 0.875rem; background: var(--ds-surface-raised); }
.help :deep(tr) { padding: 0.75rem 1rem; }
.help :deep(tr + tr) { border-top: 1px solid var(--ds-line); }
.help :deep(td:first-child) { font-weight: 700; }
</style>
