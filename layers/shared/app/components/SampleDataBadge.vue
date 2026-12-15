<script setup lang="ts">
/**
 * "Sample data" on a back-office page or panel that still shows the
 * starter's made-up figures (#49, D108), until it shows ours: Home in #45,
 * Customers as the guests list (#383), Inbox in #43. The smoke test looks
 * for data-sample-data on each such page.
 *
 * Use it twice on a page: in the navbar (shown from tablet width up) and
 * with `strip` at the top of the content (phones only), so the page title
 * keeps its room on a phone.
 */
defineProps<{ strip?: boolean }>()
const text = 'Made-up figures from the starter template, not your data. Real figures replace them as each part is built.'
</script>

<template>
  <p v-if="strip" data-sample-data class="sm:hidden flex items-center gap-2 px-3 py-1.5 text-xs bg-warning/10 text-warning">
    <UIcon name="i-lucide-flask-conical" class="size-4 shrink-0" />
    <span><strong>Sample data:</strong> made-up figures, not yours.</span>
  </p>
  <UTooltip v-else :text="text">
    <UBadge data-sample-data class="hidden sm:inline-flex" color="warning" variant="subtle" icon="i-lucide-flask-conical" label="Sample data" />
  </UTooltip>
</template>
