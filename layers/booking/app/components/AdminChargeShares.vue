<script setup lang="ts">
/** Who is paid what from a charge settled by hand, were its shares on the payout list (#921, D394) */
import { staffCedis } from '../../shared/utils/staff'

defineProps<{ shares: { partners: Array<{ name: string, amountPesewas: number | null }>, hostPesewas: number } }>()
</script>

<template>
  <ul class="text-xs text-muted">
    <li v-for="p in shares.partners" :key="p.name">{{ p.name }}: {{ p.amountPesewas == null ? 'no rate yet, so set it first' : staffCedis(p.amountPesewas) }}</li>
    <li v-if="shares.hostPesewas">The host's own stops: up to {{ staffCedis(shares.hostPesewas) }}, less if the charge is less than the terms keep. Record all of the charge before paying it.</li>
  </ul>
</template>
