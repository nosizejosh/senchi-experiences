<script setup lang="ts">
/** One of the scout screens' icons (#1103), drawn in the text's colour. For looks: the words beside it say what it is */
defineProps<{ name: ScoutIconName }>()
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -- our own drawings, never anything typed -->
  <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="SCOUT_ICONS[name]" />
</template>
