<script setup lang="ts">
/** A hunt's sponsor, one quiet line (D518; canvas "Hunts by the ticket"): only where `sponsorOf()` gave one */
import type { SponsorMark } from '../../shared/utils/sponsor'

defineProps<{ sponsor: SponsorMark }>()
</script>

<template>
  <div class="thanks">
    <img v-if="sponsor.logo" :src="sponsor.logo" alt="" width="72" height="40" loading="lazy">
    <p><span class="lab">With thanks to</span><b>{{ sponsor.name }}</b><span v-if="sponsor.line" class="line">{{ sponsor.line }}</span></p>
  </div>
</template>

<style scoped>
.thanks { display: flex; align-items: center; gap: 0.75rem; padding: 0.75rem 0; border-block: 1px solid var(--ds-line); }
.thanks img { flex: none; width: 72px; height: 40px; object-fit: contain; border-radius: 10px; background: var(--ds-surface-muted); }
.lab { display: block; font-size: 0.8125rem; font-weight: 700; color: var(--ds-ink-muted); }
.line { display: block; font-size: 0.875rem; }
</style>
