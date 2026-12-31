<script setup lang="ts">
/** One prospect (#1103, D443): who to ask for, the way there, its pack, and every visit made */
import { emptyPack, packItems } from '../../shared/utils/packs'
import { categoryName, FIRST_CATEGORIES, PROSPECT_STATUSES, VISIT_OUTCOMES } from '../../shared/utils/scouts'
import type { ShownProspect } from '../../shared/utils/phoneQueue'
import { scoutCheckWords } from '../../shared/utils/verify'
import type { ScoutHome } from '../utils/scoutStore'

const props = defineProps<{ prospect: ShownProspect, home: ScoutHome, slug: string, today: string }>()
defineEmits<{ close: [], visit: [], change: [], pack: [] }>()
const items = computed(() => packItems(props.prospect.pack ?? emptyPack(props.prospect.category), props.prospect.photos, props.home.pack).filter(i => i.needed))
const done = computed(() => items.value.filter(i => i.done).length)
const next = computed(() => items.value.find(i => !i.done))
const sent = computed(() => props.prospect.pack?.status === 'submitted')
const check = computed(() => props.prospect.check && ['call', 'test', 'passed'].includes(props.prospect.check.stage) ? props.prospect.check : null)
const first = computed(() => props.prospect.photos.find(p => p.kind === 'photo'))
const way = computed(() => `https://www.google.com/maps/dir/?api=1&destination=${props.prospect.lat},${props.prospect.lng}`)
</script>

<template>
  <div class="page">
    <header class="bar">
      <button type="button" class="icon" aria-label="Back to your prospects" @click="$emit('close')"><ScoutIcon name="back" /></button>
      <h1 tabindex="-1">{{ prospect.name }}</h1>
    </header>

    <section class="about" aria-label="About them">
      <ScoutPhoto v-if="first" :key="first.id" :slug="slug" :prospect="prospect.id" :photo="first" :alt="prospect.name" />
      <p class="line"><span class="tile"><ScoutIcon :name="prospect.category" /></span><span class="grow"><b>{{ categoryName(prospect.category, home.categories ?? FIRST_CATEGORIES) }}{{ prospect.area ? `, ${prospect.area}` : '' }}</b><span class="sub">{{ PROSPECT_STATUSES[prospect.status] }}</span><span v-if="prospect.waiting" class="sub is-waiting">Something here is waiting to send</span></span></p>
      <p v-if="prospect.contactName || prospect.contactPhone">Ask for {{ [prospect.contactName, prospect.contactPhone].filter(Boolean).join(', ') }}</p>
      <p v-if="prospect.note" class="note">{{ prospect.note }}</p>
      <div class="two">
        <a v-if="prospect.contactPhone" class="small" :href="`tel:${prospect.contactPhone}`"><ScoutIcon name="phone" />Call</a>
        <a class="small" :href="way" target="_blank" rel="noopener"><ScoutIcon name="pin" />Directions</a>
        <button type="button" class="small" @click="$emit('change')">Change it</button>
      </div>
    </section>

    <section aria-labelledby="pack-h">
      <h2 id="pack-h">The pack</h2>
      <button type="button" class="card pack" @click="$emit('pack')">
        <span class="grow">
          <template v-if="sent"><b>{{ check?.stage === 'passed' ? 'Passed' : 'Sent to us' }}</b><span class="sub">{{ check ? scoutCheckWords(check) : 'You can take it back to change it.' }}</span></template>
          <template v-else-if="prospect.check?.stage === 'returned'"><b class="is-waiting">We sent it back</b><span class="sub">{{ [...prospect.check.why, prospect.check.note].filter(Boolean)[0] }}</span></template>
          <template v-else><b>{{ done }} of {{ items.length }} there</b><span class="meter" aria-hidden="true"><span :style="{ width: `${items.length ? done / items.length * 100 : 100}%` }" /></span><span class="sub">{{ next ? `Next: ${next.label.toLowerCase()}` : 'Ready to send' }}</span></template>
        </span>
        <ScoutIcon name="next" class="go" />
      </button>
    </section>

    <ScoutAgreement :key="prospect.id" :slug="slug" :prospect="prospect.id" :name="prospect.name" />

    <section aria-labelledby="visits-h">
      <h2 id="visits-h">Visits</h2>
      <p v-if="!prospect.visits.length" class="sub">None yet.</p>
      <ul v-else class="list">
        <li v-for="v in prospect.visits" :key="v.id" class="visit"><b>{{ VISIT_OUTCOMES[v.outcome].label }}</b><span class="sub">{{ agoWords(v.visitedAt, today) }}</span><p v-if="v.note" class="note">{{ v.note }}</p></li>
      </ul>
    </section>

    <div class="dock"><button type="button" class="big" @click="$emit('visit')"><ScoutIcon name="plus" />Log a visit</button></div>
  </div>
</template>

<style scoped>
.about { display: grid; gap: 0.75rem; }
.line { display: flex; align-items: center; gap: 0.875rem; }
.note { white-space: pre-line; overflow-wrap: anywhere; }
.pack { display: flex; align-items: center; gap: 0.75rem; width: 100%; text-align: left; }
.pack .grow { gap: 0.5rem; }
.visit { display: grid; gap: 0.125rem; padding: 0.75rem 0.875rem; }
</style>
