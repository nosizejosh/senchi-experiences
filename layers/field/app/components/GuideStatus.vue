<script setup lang="ts">
/** Whether a place can be booked, in words and a dot, never by the colour alone (#1128) */
defineProps<{ bookable: boolean }>()
</script>

<template>
  <span class="inline-flex flex-none items-center gap-2 text-sm font-bold" :class="bookable ? 'text-ds-success' : 'text-ds-warning'">
    <i class="size-2.5 rounded-full" :class="bookable ? 'bg-ds-lagoon' : 'bg-ds-sun'" aria-hidden="true" />{{ bookable ? 'Book it today' : 'Coming' }}
  </span>
</template>
