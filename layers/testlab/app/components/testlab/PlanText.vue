<script setup lang="ts">
/**
 * A piece of the master test plan (#484, D156): steps, an expected result or
 * a section's notes, as HTML the server rendered from docs/test-plans. Raw
 * HTML in a plan is shown as text there, so nothing here comes from a user.
 */
defineProps<{ html: string }>()
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -->
  <div class="plan-text" v-html="html" />
</template>

<style scoped>
.plan-text { line-height: 1.55; overflow-wrap: anywhere; }
.plan-text :deep(p + p), .plan-text :deep(p + ul), .plan-text :deep(p + ol), .plan-text :deep(ul + p), .plan-text :deep(ol + p), .plan-text :deep(table), .plan-text :deep(pre) { margin-top: 0.5rem; }
.plan-text :deep(ul) { list-style: disc; padding-left: 1.25rem; }
.plan-text :deep(ol) { list-style: decimal; padding-left: 1.25rem; }
.plan-text :deep(li) { margin: 0.15rem 0; }
.plan-text :deep(a) { color: var(--ui-primary); text-decoration: underline; text-underline-offset: 2px; }
.plan-text :deep(code) { font-size: 0.875em; padding: 0.1em 0.3em; border-radius: 0.25rem; background: var(--ui-bg-elevated); }
.plan-text :deep(pre) { padding: 0.5rem; border-radius: 0.375rem; background: var(--ui-bg-elevated); overflow-x: auto; }
.plan-text :deep(pre code) { padding: 0; background: none; }
.plan-text :deep(strong) { font-weight: 600; }
.plan-text :deep(table) { display: block; overflow-x: auto; border-collapse: collapse; font-size: 0.875em; }
.plan-text :deep(th), .plan-text :deep(td) { border: 1px solid var(--ui-border); padding: 0.25rem 0.5rem; text-align: left; vertical-align: top; }
</style>
