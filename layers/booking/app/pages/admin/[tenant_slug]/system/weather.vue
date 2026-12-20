<script setup lang="ts">
/**
 * System → Weather (#651, D267, D268): the calls a weather change runs on
 * (D261), as settings with how they were built as the defaults. Sys-admins
 * only (the server's System guard refuses everyone else, D27); saving needs
 * two-step sign-in and a reason, and applies to changes asked from then on.
 * Each product's own weather lines (rain and wind) stay on the product.
 * docs/manual/04-platform-switches.md#weather-changes
 */
</script>

<template>
  <div class="space-y-4 p-4">
    <div class="space-y-1">
      <h1 class="text-xl font-semibold text-highlighted">Weather</h1>
      <p class="max-w-3xl text-sm text-muted">
        When an outdoor stop's forecast crosses its partner's line, the guest can move it to the next day or swap it for an indoor stop. These are the calls those changes run on. The lines themselves (rain and wind) are set on each product.
      </p>
    </div>
    <AdminRuleSettings group="weather" />
  </div>
</template>
