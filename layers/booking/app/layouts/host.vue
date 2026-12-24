<script setup lang="ts">
/** The host app's own shell (#66, D286): back-office colours with none of the back office's code, so Today opens fast and with no signal */
useHead({ htmlAttrs: { 'data-mode': 'backoffice' } })
</script>

<template>
  <div class="host-shell"><slot /></div>
</template>

<style scoped>
.host-shell { min-height: 100dvh; background: var(--ds-surface); color: var(--ds-ink); }
</style>
