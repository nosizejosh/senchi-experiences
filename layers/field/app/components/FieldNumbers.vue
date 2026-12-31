<script setup lang="ts">
/** The numbers to ring (#1108), from the emergency runbook, kept on the phone so they are there with no signal for the page. A call needs only the phone's own network */
defineProps<{ numbers: Array<{ name: string, number: string }> }>()
</script>

<template>
  <ul v-if="numbers.length" class="numbers">
    <li v-for="n in numbers" :key="n.number"><a :href="`tel:${n.number.replace(/\s+/g, '')}`" class="wide"><ScoutIcon name="phone" /><span><b>{{ n.number }}</b> {{ n.name }}</span></a></li>
  </ul>
</template>

<style scoped>
.numbers { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: 0.5rem; }
.numbers span { min-width: 0; line-height: 1.25; }
</style>
