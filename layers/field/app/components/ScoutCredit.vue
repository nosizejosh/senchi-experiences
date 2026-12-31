<script setup lang="ts">
/** Whose list a starter place is from (#1306, D482): under every screen that shows one, since its licence asks */
import { BASE_CREDIT } from '../../shared/utils/basePlaces'
</script>

<template>
  <p class="sub">From {{ BASE_CREDIT.words }} <template v-for="(l, i) in BASE_CREDIT.links" :key="l.url"><template v-if="i"> · </template><a :href="l.url" target="_blank" rel="noopener">{{ l.label }}</a></template></p>
</template>

<style scoped>
a { display: inline-flex; align-items: center; min-height: 2.75rem; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }
</style>
