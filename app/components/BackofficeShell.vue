<script setup lang="ts">
/**
 * Everything but the guest pages (#243): Nuxt UI's app shell (toasts,
 * overlays, tooltips) and its stylesheet. app.vue loads this only when the
 * page's layout isn't `guest`, so guests never download either.
 */
import '~/assets/css/backoffice.css'
</script>

<template>
  <UApp>
    <slot />
  </UApp>
</template>
