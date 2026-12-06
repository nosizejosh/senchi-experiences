<script setup lang="ts">
/**
 * Everything but the guest pages (#243): Nuxt UI's app shell (toasts,
 * overlays, tooltips) and its stylesheet, and the back office's text
 * (vue-i18n, D58). app.vue loads this only when the page's layout isn't
 * `guest`, so guests never download any of them.
 */
import '~/assets/css/backoffice.css'
import { installBackofficeI18n } from '~/backoffice/i18n'

installBackofficeI18n()
</script>

<template>
  <UApp>
    <slot />
  </UApp>
</template>
