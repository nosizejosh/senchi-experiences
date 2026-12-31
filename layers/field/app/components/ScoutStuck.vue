<script setup lang="ts">
/** Something the server didn't take (#1103, D443): what it said, and for a clash both answers side by side. It stays until the scout settles it */
import { clashRows, stuckTitle, type Stuck } from '../../shared/utils/phoneQueue'
import type { ScoutCategory } from '../../shared/utils/scouts'

const props = defineProps<{ stuck: Stuck, categories?: ScoutCategory[], /** Can be put right in the form it came from */ canChange: boolean, canOpen: boolean, /** With a safety report: nobody has heard of it, so the numbers to ring come with it (#1108) */ emergency: Array<{ name: string, number: string }> }>()
defineEmits<{ change: [], open: [], again: [], mine: [], off: [] }>()
const safety = computed(() => props.stuck.entry.kind === 'report' && props.stuck.entry.send.body.kind === 'safety')
const rows = computed(() => clashRows(props.stuck, props.categories))
</script>

<template>
  <section class="card stuck">
    <h2>{{ stuckTitle(stuck.entry) }}</h2>
    <template v-if="rows.length">
      <p>It was changed somewhere else while you had no signal. Which is right?</p>
      <dl v-for="r in rows" :key="r.label">
        <dt>{{ r.label }}</dt>
        <dd><span>You wrote</span>{{ r.mine }}</dd>
        <dd><span>It says now</span>{{ r.now }}</dd>
      </dl>
      <div class="two mt"><button type="button" class="small" @click="$emit('mine')">Use mine</button><button type="button" class="small" @click="$emit('off')">Keep what's there</button></div>
    </template>
    <template v-else>
      <p>{{ stuck.said }}</p>
      <template v-if="safety"><p class="mt">If someone is hurt, ring now.</p><FieldNumbers :numbers="emergency" class="mt" /></template>
      <button v-if="canOpen" type="button" class="small full mt" @click="$emit('open')">Open the one you have</button>
      <div class="two mt"><button v-if="canChange" type="button" class="small" @click="$emit('change')">Change it</button><button v-else type="button" class="small" @click="$emit('again')">Try again</button><button type="button" class="small" @click="$emit('off')">Take it off</button></div>
    </template>
  </section>
</template>

<style scoped>
.stuck { border: 2px solid var(--ds-danger); overflow-wrap: anywhere; }
dl { margin-top: 0.75rem; padding: 0.75rem; border-radius: 0.75rem; background: var(--ds-surface-muted); }
dt { margin-bottom: 0.25rem; font-weight: 800; }
dd { display: grid; grid-template-columns: 6.5rem 1fr; gap: 0.5rem; padding: 0.125rem 0; }
dd span { font-size: 0.875rem; color: var(--ds-ink-muted); }
.full { width: 100%; }
</style>
