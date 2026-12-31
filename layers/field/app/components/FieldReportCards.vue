<script setup lang="ts">
/** What the scout reported, and where each stands (#1108). A safety report nobody has yet keeps the numbers to ring in front of them, and says plainly when nobody has been called */
import { REPORT_KINDS, reportStateWords, type ScoutReportView } from '../../shared/utils/fieldReports'

const props = defineProps<{ reports: ScoutReportView[], emergency: Array<{ name: string, number: string }>, today: string, /** Why nothing goes, when it isn't the signal */ why?: string }>()
const alarm = computed(() => props.reports.filter(r => r.kind === 'safety' && (r.state === 'waiting' || r.state === 'sent')))
const goes = computed(() => props.why === 'signed-out' ? 'goes once you sign in, below' : props.why === 'not-yours' ? 'can\'t go: you aren\'t a scout here any more' : 'goes the moment it can. With no signal, try higher ground or the road')
const rest = computed(() => props.reports.filter(r => !alarm.value.includes(r)))
</script>

<template>
  <section v-for="r in alarm" :key="r.id" class="card alarm" role="status">
    <h2>{{ reportStateWords(r) }}</h2>
    <p>{{ r.state === 'waiting' ? `Your safety report ${goes}. If someone is hurt, ring now.` : 'Your safety report reached us. If someone is hurt, ring as well.' }}</p>
    <FieldNumbers :numbers="emergency" class="mt" />
  </section>
  <section v-if="rest.length" aria-labelledby="h-reports">
    <h2 id="h-reports" class="cap">Your reports</h2>
    <ul class="list">
      <li v-for="r in rest" :key="r.id" class="row">
        <span class="tile"><ScoutIcon :name="r.state === 'closed' ? 'check' : 'warning'" /></span>
        <span class="grow"><b>{{ REPORT_KINDS[r.kind].label }}</b><span class="sub" :class="{ 'is-waiting': r.state === 'waiting' }">{{ reportStateWords(r) }} · {{ agoWords(r.at, today) }}</span></span>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.alarm { border: 2px solid var(--ds-danger); }
.cap { margin-bottom: 0.5rem; font-size: 0.9375rem; }
</style>
