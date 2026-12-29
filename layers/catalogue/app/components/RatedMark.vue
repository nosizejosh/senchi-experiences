<script setup lang="ts">
/**
 * What guests who went gave it, small enough for a list (#774, D464): a star,
 * the average and how many. Read aloud as the product's own page says it.
 */
defineProps<{ rating: { average: number, count: number } }>()
</script>

<template>
  <span class="whitespace-nowrap">
    <svg class="mr-1 inline-block align-[-0.125em]" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z" fill="var(--ds-sun)" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" /></svg>
    <span aria-hidden="true"><b>{{ rating.average }}</b> ({{ rating.count }})</span>
    <span class="sr-only">{{ rating.average }} out of 5, from {{ rating.count }} guests who went</span>
  </span>
</template>
