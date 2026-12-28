<script setup lang="ts">
/** One of the scout screens' icons (#1103), drawn in the text's colour. For looks: the words beside it say what it is */
const props = defineProps<{ name: ScoutIconName | (string & {}) }>()
// A kind added since (#1109) has no drawing of its own: a place's pin
const drawn = computed(() => SCOUT_ICONS[props.name as ScoutIconName] ?? SCOUT_ICONS.pin)
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -- our own drawings, never anything typed -->
  <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="drawn" />
</template>
