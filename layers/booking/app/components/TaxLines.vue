<script setup lang="ts">
/**
 * The taxes inside a total (#549, D215), under it: prices include them, so
 * each line says how much of the total it is. Which taxes and items guests
 * see is a setting; anything not itemised is "Includes taxes and levies".
 * A guest component: no Nuxt UI, no i18n.
 */
defineProps<{ taxes: { lines: Array<{ label: string, rateBp: number, amountPesewas: number }>, more: boolean } | null | undefined }>()
const cedis = (p: number | null | undefined) => formatCedis(p) ?? ''
</script>

<template>
  <div v-if="taxes && (taxes.lines.length || taxes.more)" class="taxes text-[0.8125rem] text-theme-muted">
    <p v-for="t in taxes.lines" :key="t.label" class="row"><span>Includes {{ t.label }} {{ percentOf(t.rateBp) }}</span><span>{{ cedis(t.amountPesewas) }}</span></p>
    <p v-if="taxes.more" class="row"><span>{{ taxes.lines.length ? 'Includes other taxes and levies' : 'Includes taxes and levies' }}</span></p>
  </div>
</template>

<style scoped>
.taxes .row { display: flex; justify-content: space-between; gap: 0.75rem; padding-left: 0.75rem; }
</style>
